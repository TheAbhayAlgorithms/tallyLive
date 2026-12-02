import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { env } from "@/config/env";
import {
  CreatePollInputSchema,
  IsoDateSchema,
  UpdatePollInputSchema,
  type AuditLogEntry,
  type CreatePollInput,
  type DashboardSort,
  type DashboardStatusFilter,
  type PollAdmin,
} from "@/contracts";
import { db } from "@/lib/db";
import {
  AppError,
  conflict,
  forbidden,
  gone,
  notFound,
  unauthorized,
  validation,
} from "@/lib/errors";
import { decodeCursor, encodeCursor, type Viewer } from "@/lib/http";
import { generatePollCode } from "@/lib/ids/code";
import { getRealtimeAdapter } from "@/lib/realtime";
import { redis } from "@/lib/redis";
import { checkText } from "@/modules/moderation/filter";
import { isOwnerOrAdmin } from "@/modules/votes/service";
import { assertValidTransition, effectiveStatus } from "./lifecycle";
import { getOptionColor } from "./palette";
import {
  countOpenPollsByOwner,
  createPollInTransaction,
  getDashboardSummary,
  getPollByIdOrCodeEvenDeleted,
  listAuditLogsForPoll,
  listPollsForDashboard,
  type CreatePollRepoInput,
  type PollWithOptions,
} from "./repo";

export type CreatePollResult = PollAdmin & {
  adminKey?: string;
};

export interface PollServiceDeps {
  countOpenPollsByOwner: (ownerId: string) => Promise<number>;
  createPollInTransaction: (input: CreatePollRepoInput) => Promise<PollWithOptions>;
  generateCode: () => string;
  appUrl: string;
}

const defaultDeps: PollServiceDeps = {
  countOpenPollsByOwner,
  createPollInTransaction,
  generateCode: generatePollCode,
  appUrl: env.APP_URL,
};

function isCodeUniqueViolation(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
    const target = err.meta?.target;
    if (Array.isArray(target)) {
      return target.includes("code");
    }
    return true;
  }
  return false;
}

function mapPollToAdmin(
  record: PollWithOptions,
  appUrl: string,
  now: Date = new Date(),
  adminKey?: string,
): CreatePollResult {
  const adminUrl = adminKey
    ? `${appUrl}/p/${record.code}/admin#key=${adminKey}`
    : `${appUrl}/p/${record.code}/admin`;

  return {
    id: record.id,
    code: record.code,
    question: record.question,
    description: record.description,
    type: record.type,
    maxSelections: record.maxSelections,
    ...("maxEntries" in record && typeof record.maxEntries === "number"
      ? { maxEntries: record.maxEntries }
      : {}),
    ...("allowUpvotes" in record && typeof record.allowUpvotes === "boolean"
      ? { allowUpvotes: record.allowUpvotes }
      : {}),
    ...("answersLocked" in record && typeof record.answersLocked === "boolean"
      ? { answersLocked: record.answersLocked }
      : {}),
    ...("roundsMode" in record && typeof record.roundsMode === "boolean"
      ? { roundsMode: record.roundsMode }
      : {}),
    ...("quizMode" in record && typeof record.quizMode === "boolean"
      ? { quizMode: record.quizMode }
      : {}),
    ...("roundDurationSec" in record && typeof record.roundDurationSec === "number"
      ? { roundDurationSec: record.roundDurationSec }
      : {}),
    ...("revealDelaySec" in record && typeof record.revealDelaySec === "number"
      ? { revealDelaySec: record.revealDelaySec }
      : {}),
    ...("embedEnabled" in record && typeof record.embedEnabled === "boolean"
      ? { embedEnabled: record.embedEnabled }
      : {}),
    ...("hideBranding" in record && typeof record.hideBranding === "boolean"
      ? { hideBranding: record.hideBranding }
      : {}),
    ...("allowedOrigins" in record && Array.isArray(record.allowedOrigins)
      ? { allowedOrigins: record.allowedOrigins }
      : {}),
    status: effectiveStatus(record, now),
    options: record.options.map((o) => ({
      id: o.id,
      label: o.label,
      position: o.position,
      color: o.color,
    })),
    resultsVisibility: record.resultsVisibility,
    requireLogin: record.requireLogin,
    closesAt: record.closesAt ? record.closesAt.toISOString() : null,
    totalVotes: record.totalVotes,
    viewer: {
      hasVoted: false,
      canSeeResults: true,
      votedOptionIds: [],
    },
    ownerId: record.ownerId,
    createdAt: record.createdAt.toISOString(),
    reportCount: 0,
    adminUrl,
    version: record.version,
    allowAnonymousName: record.allowAnonymousName,
    ...(adminKey ? { adminKey } : {}),
  };
}

async function loadOwnedPoll(idOrCode: string, viewer: Viewer, adminKey: string | null) {
  const record = await db.poll.findFirst({
    where: { OR: [{ id: idOrCode }, { code: idOrCode }] },
    include: { options: { orderBy: { position: "asc" } } },
  });

  if (!record) throw notFound("Poll not found", "POLL_NOT_FOUND");
  if (record.deletedAt) throw gone("Poll has been deleted");

  if (viewer.kind !== "user" && !adminKey) {
    throw unauthorized("Owner session or X-Admin-Key is required");
  }
  if (!isOwnerOrAdmin(record, viewer, adminKey)) {
    throw forbidden("You do not have permission to manage this poll");
  }

  return record;
}

export function createPollService(deps: PollServiceDeps = defaultDeps) {
  return {
    async createPoll(
      rawInput: unknown,
      viewer: Viewer,
      requestMeta: { requestId: string },
    ): Promise<CreatePollResult> {
      const input: CreatePollInput = CreatePollInputSchema.parse(rawInput);

      // Content moderation check on question, description, and options (never echo matched term)
      const modFieldErrors: Array<{ path: string; message: string; code: string }> = [];
      if (!checkText(input.question, { blockedTerms: input.blockedTerms }).ok) {
        modFieldErrors.push({
          path: "question",
          message: "Question contains disallowed content",
          code: "CONTENT_REJECTED",
        });
      }
      if (input.description && !checkText(input.description, { blockedTerms: input.blockedTerms }).ok) {
        modFieldErrors.push({
          path: "description",
          message: "Description contains disallowed content",
          code: "CONTENT_REJECTED",
        });
      }
      input.options.forEach((opt, idx) => {
        if (!checkText(opt.label, { blockedTerms: input.blockedTerms }).ok) {
          modFieldErrors.push({
            path: `options.${idx}.label`,
            message: "Option contains disallowed content",
            code: "CONTENT_REJECTED",
          });
        }
      });
      if (modFieldErrors.length > 0) {
        throw new AppError({
          code: "CONTENT_REJECTED",
          status: 422,
          title: "Content Rejected",
          detail: "One or more fields contain disallowed content",
          fieldErrors: modFieldErrors,
        });
      }

      const ownerId = viewer.kind === "user" ? viewer.userId : null;
      if (ownerId) {
        const userRecord = await db.user.findUnique({
          where: { id: ownerId },
          select: { isBanned: true },
        });
        if (userRecord?.isBanned) {
          throw forbidden("Your account has been suspended from creating polls");
        }
        const openCount = await deps.countOpenPollsByOwner(ownerId);
        if (openCount >= 20) {
          throw forbidden("You have reached the maximum of 20 open polls per account");
        }
      }

      const now = new Date();
      const status = input.opensAt && input.opensAt.getTime() > now.getTime() ? "DRAFT" : "OPEN";

      const adminKey = ownerId ? undefined : crypto.randomBytes(32).toString("base64url");
      const adminKeyHash = adminKey
        ? crypto.createHash("sha256").update(adminKey).digest("hex")
        : null;

      const options = input.options.map((opt, idx) => ({
        label: opt.label,
        position: idx,
        color: opt.color ?? getOptionColor(idx),
        isCorrect: Boolean(opt.isCorrect),
      }));

      let created: PollWithOptions | null = null;
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = deps.generateCode();
        try {
          created = await deps.createPollInTransaction({
            code,
            ownerId,
            adminKeyHash,
            question: input.question,
            description: input.description ?? null,
            type: input.type,
            maxSelections: input.type === "MULTIPLE" ? input.maxSelections : 1,
            maxEntries: input.type === "WORDCLOUD" ? input.maxEntries : 3,
            allowUpvotes: input.type === "FREETEXT" ? input.allowUpvotes : false,
            blockedTerms: input.blockedTerms,
            roundsMode: input.roundsMode || input.quizMode,
            quizMode: input.quizMode,
            roundDurationSec: input.roundDurationSec,
            revealDelaySec: input.revealDelaySec,
            status,
            resultsVisibility: input.resultsVisibility,
            requireLogin: input.requireLogin,
            allowAnonymousName: input.allowAnonymousName,
            opensAt: input.opensAt ?? null,
            closesAt: input.closesAt ?? null,
            options,
            auditMeta: {
              requestId: requestMeta.requestId,
              creatorKind: viewer.kind,
            },
          });
          break;
        } catch (err) {
          if (isCodeUniqueViolation(err) && attempt < 4) {
            continue;
          }
          throw err;
        }
      }

      if (!created) {
        throw new Error("Failed to allocate unique poll code after retries");
      }

      return mapPollToAdmin(created, deps.appUrl, now, adminKey);
    },

    async closePoll(
      idOrCode: string,
      viewer: Viewer,
      adminKey: string | null,
      requestId: string,
    ): Promise<PollAdmin> {
      const existing = await loadOwnedPoll(idOrCode, viewer, adminKey);
      const now = new Date();

      if (existing.status === "CLOSED") {
        return mapPollToAdmin(existing, deps.appUrl, now);
      }

      assertValidTransition(existing.status, "CLOSED");

      const updated = await db.$transaction(async (tx) => {
        const poll = await tx.poll.update({
          where: { id: existing.id },
          data: {
            status: "CLOSED",
            closedAt: now,
            version: { increment: 1 },
          },
          include: { options: { orderBy: { position: "asc" } } },
        });

        await tx.auditLog.create({
          data: {
            pollId: poll.id,
            actorId: viewer.kind === "user" ? viewer.userId : null,
            action: "POLL_CLOSED",
            meta: { requestId } as object,
          },
        });

        return poll;
      });

      await getRealtimeAdapter()
        .publish(`results:${updated.id}`, {
          id: String(updated.version),
          type: "status",
          ts: now.toISOString(),
          payload: {
            pollId: updated.id,
            status: "CLOSED",
            closedAt: now.toISOString(),
          },
        })
        .catch(() => {});

      return mapPollToAdmin(updated, deps.appUrl, now);
    },

    async reopenPoll(
      idOrCode: string,
      rawBody: unknown,
      viewer: Viewer,
      adminKey: string | null,
      requestId: string,
    ): Promise<PollAdmin> {
      const existing = await loadOwnedPoll(idOrCode, viewer, adminKey);
      const now = new Date();

      let nextClosesAt: Date | null = null;
      if (rawBody && typeof rawBody === "object" && "closesAt" in rawBody && rawBody.closesAt) {
        nextClosesAt = IsoDateSchema.parse(rawBody.closesAt);
        if (nextClosesAt.getTime() <= now.getTime()) {
          throw validation("closesAt must be in the future", [
            { path: "closesAt", message: "closesAt must be in the future", code: "custom" },
          ]);
        }
      }

      if (existing.status === "OPEN" && (!existing.closesAt || existing.closesAt.getTime() > now.getTime())) {
        if (!nextClosesAt) {
          return mapPollToAdmin(existing, deps.appUrl, now);
        }
      }

      if (existing.status === "CLOSED") {
        assertValidTransition("CLOSED", "OPEN", { hasFutureOrClearedClosesAt: true });
      }

      const updated = await db.$transaction(async (tx) => {
        const poll = await tx.poll.update({
          where: { id: existing.id },
          data: {
            status: "OPEN",
            closedAt: null,
            closesAt: nextClosesAt,
            version: { increment: 1 },
          },
          include: { options: { orderBy: { position: "asc" } } },
        });

        await tx.auditLog.create({
          data: {
            pollId: poll.id,
            actorId: viewer.kind === "user" ? viewer.userId : null,
            action: "POLL_REOPENED",
            meta: { requestId, closesAt: nextClosesAt?.toISOString() ?? null } as object,
          },
        });

        return poll;
      });

      await getRealtimeAdapter()
        .publish(`results:${updated.id}`, {
          id: String(updated.version),
          type: "status",
          ts: now.toISOString(),
          payload: {
            pollId: updated.id,
            status: "OPEN",
            closedAt: null,
          },
        })
        .catch(() => {});

      return mapPollToAdmin(updated, deps.appUrl, now);
    },

    async updatePoll(
      idOrCode: string,
      rawBody: unknown,
      viewer: Viewer,
      adminKey: string | null,
      requestId: string,
    ): Promise<PollAdmin> {
      const existing = await loadOwnedPoll(idOrCode, viewer, adminKey);
      const input = UpdatePollInputSchema.parse(rawBody);
      const now = new Date();

      if (input.version !== undefined && input.version !== existing.version) {
        throw conflict(
          "This poll was updated elsewhere. Reload the latest version before saving.",
          "VERSION_CONFLICT",
        );
      }

      if (input.options !== undefined && existing.totalVotes > 0) {
        throw forbidden("Options cannot be edited once votes have been cast");
      }

      const updated = await db.$transaction(async (tx) => {
        const poll = await tx.poll.update({
          where: { id: existing.id },
          data: {
            ...(input.question !== undefined ? { question: input.question } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            ...(input.resultsVisibility !== undefined
              ? { resultsVisibility: input.resultsVisibility }
              : {}),
            ...(input.requireLogin !== undefined ? { requireLogin: input.requireLogin } : {}),
            ...(input.allowAnonymousName !== undefined
              ? { allowAnonymousName: input.allowAnonymousName }
              : {}),
            ...(input.opensAt !== undefined ? { opensAt: input.opensAt } : {}),
            ...(input.closesAt !== undefined ? { closesAt: input.closesAt } : {}),
            ...(input.maxSelections !== undefined
              ? { maxSelections: input.maxSelections }
              : {}),
            ...(input.maxEntries !== undefined ? { maxEntries: input.maxEntries } : {}),
            ...(input.allowUpvotes !== undefined ? { allowUpvotes: input.allowUpvotes } : {}),
            ...(input.answersLocked !== undefined
              ? { answersLocked: input.answersLocked }
              : {}),
            ...(input.blockedTerms !== undefined
              ? { blockedTerms: input.blockedTerms }
              : {}),
            ...(input.embedEnabled !== undefined
              ? { embedEnabled: input.embedEnabled }
              : {}),
            ...(input.allowedOrigins !== undefined
              ? { allowedOrigins: input.allowedOrigins }
              : {}),
            ...(input.hideBranding !== undefined
              ? { hideBranding: input.hideBranding }
              : {}),
            ...(input.options !== undefined && existing.totalVotes === 0
              ? {
                  options: {
                    deleteMany: {},
                    create: input.options.map((opt, idx) => ({
                      label: opt.label,
                      position: idx,
                      color: opt.color ?? getOptionColor(idx),
                    })),
                  },
                }
              : {}),
            version: { increment: 1 },
          },
          include: { options: { orderBy: { position: "asc" } } },
        });

        await tx.auditLog.create({
          data: {
            pollId: poll.id,
            actorId: viewer.kind === "user" ? viewer.userId : null,
            action: "POLL_UPDATED",
            meta: { requestId } as object,
          },
        });

        return poll;
      });

      if (input.answersLocked !== undefined && input.answersLocked !== existing.answersLocked) {
        await getRealtimeAdapter()
          .publish(`results:${updated.id}`, {
            id: `${Date.now()}`,
            type: "moderation",
            ts: new Date().toISOString(),
            payload: {
              pollId: updated.id,
              action: updated.answersLocked ? "lock_answers" : "unlock_answers",
              answersLocked: updated.answersLocked,
            },
          })
          .catch(() => {});
      }

      return mapPollToAdmin(updated, deps.appUrl, now);
    },

    async listMyPolls(
      viewer: Viewer,
      params: {
        status?: DashboardStatusFilter;
        q?: string;
        sort?: DashboardSort;
        limit?: number;
        cursor?: string;
      },
    ): Promise<{
      items: PollAdmin[];
      nextCursor: string | null;
      summary: { totalPolls: number; totalVotesThisWeek: number; livePollsNow: number };
    }> {
      if (viewer.kind !== "user") {
        throw unauthorized("Sign in to list your polls");
      }
      const now = new Date();
      const limit = Math.min(Math.max(params.limit ?? 20, 1), 100);
      const cursorId = params.cursor ? decodeCursor(params.cursor).id : undefined;

      const [page, summary] = await Promise.all([
        listPollsForDashboard({
          ownerId: viewer.userId,
          status: params.status,
          q: params.q,
          sort: params.sort,
          limit,
          cursor: cursorId,
          now,
        }),
        getDashboardSummary(viewer.userId, now),
      ]);

      const lastItem = page.hasMore ? page.items.at(-1) : undefined;
      const nextCursor = lastItem
        ? encodeCursor({ createdAt: lastItem.createdAt, id: lastItem.id })
        : null;

      return {
        items: page.items.map((p) => mapPollToAdmin(p, deps.appUrl, now)),
        nextCursor,
        summary,
      };
    },

    async deletePoll(
      idOrCode: string,
      viewer: Viewer,
      adminKey: string | null,
      requestId: string,
    ): Promise<void> {
      const existing = await loadOwnedPoll(idOrCode, viewer, adminKey);
      const now = new Date();

      await db.$transaction(async (tx) => {
        await tx.poll.update({
          where: { id: existing.id },
          data: {
            deletedAt: now,
            version: { increment: 1 },
          },
        });

        await tx.auditLog.create({
          data: {
            pollId: existing.id,
            actorId: viewer.kind === "user" ? viewer.userId : null,
            action: "POLL_DELETED",
            meta: { requestId } as object,
          },
        });
      });
    },

    async restorePoll(
      idOrCode: string,
      viewer: Viewer,
      adminKey: string | null,
      requestId: string,
    ): Promise<PollAdmin> {
      const existing = await getPollByIdOrCodeEvenDeleted(idOrCode);
      if (!existing) {
        throw notFound("Poll not found", "POLL_NOT_FOUND");
      }
      if (viewer.kind !== "user" && !adminKey) {
        throw unauthorized("Owner session or X-Admin-Key is required");
      }
      if (!isOwnerOrAdmin(existing, viewer, adminKey)) {
        throw forbidden("You do not have permission to restore this poll");
      }

      const now = new Date();
      if (!existing.deletedAt) {
        return mapPollToAdmin(existing, deps.appUrl, now);
      }

      const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      if (existing.deletedAt < thirtyDaysAgo) {
        throw gone("Poll trash retention period (30 days) has expired");
      }

      const restored = await db.$transaction(async (tx) => {
        const poll = await tx.poll.update({
          where: { id: existing.id },
          data: {
            deletedAt: null,
            version: { increment: 1 },
          },
          include: { options: { orderBy: { position: "asc" } } },
        });

        await tx.auditLog.create({
          data: {
            pollId: poll.id,
            actorId: viewer.kind === "user" ? viewer.userId : null,
            action: "POLL_RESTORED",
            meta: { requestId } as object,
          },
        });

        return poll;
      });

      return mapPollToAdmin(restored, deps.appUrl, now);
    },

    async duplicatePoll(
      idOrCode: string,
      viewer: Viewer,
      adminKey: string | null,
      requestId: string,
    ): Promise<CreatePollResult> {
      const existing = await loadOwnedPoll(idOrCode, viewer, adminKey);
      const now = new Date();

      const ownerId = viewer.kind === "user" ? viewer.userId : null;
      let plainAdminKey: string | undefined;
      let adminKeyHash: string | null = null;

      if (!ownerId) {
        plainAdminKey = crypto.randomBytes(32).toString("base64url");
        adminKeyHash = crypto.createHash("sha256").update(plainAdminKey).digest("hex");
      }

      for (let attempt = 0; attempt < 5; attempt++) {
        const code = deps.generateCode();
        try {
          const created = await deps.createPollInTransaction({
            code,
            ownerId,
            adminKeyHash,
            question: existing.question,
            description: existing.description,
            type: existing.type,
            maxSelections: existing.maxSelections,
            status: "OPEN",
            resultsVisibility: existing.resultsVisibility,
            requireLogin: existing.requireLogin,
            allowAnonymousName: existing.allowAnonymousName,
            opensAt: null,
            closesAt: null,
            options: existing.options.map((opt, idx) => ({
              label: opt.label,
              position: idx,
              color: opt.color ?? getOptionColor(idx),
            })),
            auditMeta: {
              requestId,
              duplicatedFrom: existing.id,
              source: ownerId ? "user" : "anonymous",
            },
          });

          return mapPollToAdmin(created, deps.appUrl, now, plainAdminKey);
        } catch (err) {
          if (isCodeUniqueViolation(err) && attempt < 4) {
            continue;
          }
          throw err;
        }
      }

      throw new Error("Failed to generate unique poll code after 5 attempts");
    },

    async listPollAuditLogs(
      idOrCode: string,
      viewer: Viewer,
      adminKey: string | null,
    ): Promise<AuditLogEntry[]> {
      const existing = await loadOwnedPoll(idOrCode, viewer, adminKey);
      const rows = await listAuditLogsForPoll(existing.id);
      return rows.map((row) => ({
        id: row.id,
        pollId: row.pollId,
        actorId: row.actorId,
        action: row.action,
        meta:
          row.meta && typeof row.meta === "object" && !Array.isArray(row.meta)
            ? (row.meta as Record<string, unknown>)
            : {},
        createdAt: row.createdAt.toISOString(),
      }));
    },
  };
}

export const pollService = createPollService();

export async function sweepExpiredPolls(now: Date = new Date()): Promise<{
  sweptIds: string[];
  locked: boolean;
}> {
  const lockKey = "sweep:polls:lock";
  try {
    if (redis.status === "wait") {
      await redis.connect();
    }
    const acquired = await redis.set(lockKey, "1", "EX", 25, "NX");
    if (acquired !== "OK") {
      return { sweptIds: [], locked: false };
    }
  } catch {
    // Proceed even if Redis lock is unavailable
  }

  try {
    const closedRows = await db.$queryRaw<Array<{ id: string; version: number }>>`
      UPDATE "Poll"
      SET "status" = 'CLOSED',
          "closedAt" = ${now},
          "version" = "version" + 1,
          "updatedAt" = ${now}
      WHERE "status" = 'OPEN'
        AND "deletedAt" IS NULL
        AND "closesAt" IS NOT NULL
        AND "closesAt" <= ${now}
      RETURNING "id", "version"
    `;

    const adapter = getRealtimeAdapter();
    for (const row of closedRows) {
      await adapter
        .publish(`results:${row.id}`, {
          id: String(row.version),
          type: "status",
          ts: now.toISOString(),
          payload: {
            pollId: row.id,
            status: "CLOSED",
            closedAt: now.toISOString(),
          },
        })
        .catch(() => {});
    }

    return { sweptIds: closedRows.map((r) => r.id), locked: true };
  } finally {
    await redis.del(lockKey).catch(() => {});
  }
}

export async function listPublicTemplates(params: { category?: string; q?: string }) {
  const templates = await db.template.findMany({
    where: {
      isPublic: true,
      ...(params.category ? { category: params.category } : {}),
      ...(params.q
        ? {
            title: {
              contains: params.q,
              mode: "insensitive",
            },
          }
        : {}),
    },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      slug: true,
      title: true,
      category: true,
      payload: true,
    },
  });

  return templates;
}
