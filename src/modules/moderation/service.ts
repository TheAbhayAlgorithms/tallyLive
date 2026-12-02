import { z } from "zod";
import { db } from "@/lib/db";
import { forbidden, gone, notFound } from "@/lib/errors";
import type { Viewer } from "@/lib/http";
import { requireOwnerOrAdminKey, requireUser } from "@/modules/auth/guards";
import { cleanText } from "@/modules/common/schema";
import { resolveStoredVoterId } from "@/modules/votes/service";

export const ReportBodySchema = z.object({
  reason: z.enum([
    "SPAM",
    "HARASSMENT",
    "HATE_SPEECH",
    "MISINFORMATION",
    "HATE",
    "SEXUAL",
    "VIOLENCE",
    "SCAM",
    "OTHER",
  ]),
  note: cleanText(1, 500).optional(),
});

export const AdminReportActionSchema = z.object({
  action: z.enum(["DISMISS", "HIDE_POLL", "BAN_CREATOR"]),
});

async function requireAdminRole(viewer: Viewer): Promise<string> {
  const { userId } = requireUser(viewer);
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true },
  });
  if (!user || user.role !== "ADMIN") {
    throw forbidden("Administrator role is required");
  }
  return user.id;
}

/**
 * Submits an idempotent report (one per voter per poll).
 * Auto-flags poll as `underReview` once 5 distinct reports are recorded.
 */
export async function submitPollReport(
  idOrCode: string,
  rawBody: unknown,
  viewer: Viewer,
) {
  const input = ReportBodySchema.parse(rawBody);
  const reporterVoterId = resolveStoredVoterId(viewer);

  return db.$transaction(async (tx) => {
    const poll = await tx.poll.findFirst({
      where: { OR: [{ id: idOrCode }, { code: idOrCode }] },
      select: { id: true, deletedAt: true, underReview: true },
    });
    if (!poll) throw notFound("Poll not found", "POLL_NOT_FOUND");
    if (poll.deletedAt) throw gone("Poll has been deleted");

    const existing = await tx.report.findUnique({
      where: {
        pollId_reporterVoterId: {
          pollId: poll.id,
          reporterVoterId,
        },
      },
    });

    if (existing) {
      return {
        id: existing.id,
        pollId: existing.pollId,
        reason: existing.reason,
        status: existing.status,
        duplicate: true,
      };
    }

    const created = await tx.report.create({
      data: {
        pollId: poll.id,
        reporterVoterId,
        reason: input.reason,
        note: input.note ?? null,
      },
    });

    const openCount = await tx.report.count({
      where: { pollId: poll.id, status: "OPEN" },
    });

    if (openCount >= 5 && !poll.underReview) {
      await tx.poll.update({
        where: { id: poll.id },
        data: { underReview: true },
      });
      await tx.auditLog.create({
        data: {
          pollId: poll.id,
          action: "POLL_AUTO_FLAGGED",
          meta: { openReportCount: openCount } as object,
        },
      });
    }

    await tx.auditLog.create({
      data: {
        pollId: poll.id,
        actorId: viewer.kind === "user" ? viewer.userId : null,
        action: "POLL_REPORTED",
        meta: { reason: input.reason, reportId: created.id } as object,
      },
    });

    return {
      id: created.id,
      pollId: created.pollId,
      reason: created.reason,
      status: created.status,
      duplicate: false,
    };
  });
}

export async function listAdminReports(
  viewer: Viewer,
  statusFilter?: "OPEN" | "REVIEWED" | "ACTIONED",
) {
  await requireAdminRole(viewer);
  const reports = await db.report.findMany({
    where: statusFilter ? { status: statusFilter } : undefined,
    orderBy: { createdAt: "desc" },
    take: 100,
    include: {
      poll: {
        select: {
          id: true,
          code: true,
          question: true,
          status: true,
          underReview: true,
          isBlocked: true,
          ownerId: true,
          totalVotes: true,
        },
      },
    },
  });

  return reports.map((r) => ({
    id: r.id,
    pollId: r.pollId,
    reason: r.reason,
    note: r.note,
    status: r.status,
    createdAt: r.createdAt.toISOString(),
    poll: r.poll,
  }));
}

export async function actionAdminReport(
  reportId: string,
  rawBody: unknown,
  viewer: Viewer,
) {
  const adminId = await requireAdminRole(viewer);
  const { action } = AdminReportActionSchema.parse(rawBody);

  return db.$transaction(async (tx) => {
    const report = await tx.report.findUnique({
      where: { id: reportId },
      include: {
        poll: { select: { id: true, ownerId: true } },
      },
    });
    if (!report) {
      throw notFound("Report not found", "POLL_NOT_FOUND");
    }

    if (action === "DISMISS") {
      const updated = await tx.report.update({
        where: { id: reportId },
        data: { status: "REVIEWED" },
      });
      const remainingOpen = await tx.report.count({
        where: { pollId: report.pollId, status: "OPEN" },
      });
      if (remainingOpen === 0) {
        await tx.poll.update({
          where: { id: report.pollId },
          data: { underReview: false },
        });
      }
      await tx.auditLog.create({
        data: {
          pollId: report.pollId,
          actorId: adminId,
          action: "REPORT_DISMISSED",
          meta: { reportId } as object,
        },
      });
      return { id: updated.id, status: updated.status, action };
    }

    if (action === "HIDE_POLL") {
      const updated = await tx.report.update({
        where: { id: reportId },
        data: { status: "ACTIONED" },
      });
      await tx.poll.update({
        where: { id: report.pollId },
        data: { isBlocked: true, status: "CLOSED", closedAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          pollId: report.pollId,
          actorId: adminId,
          action: "POLL_BLOCKED",
          meta: { reportId } as object,
        },
      });
      return { id: updated.id, status: updated.status, action };
    }

    // BAN_CREATOR
    const updated = await tx.report.update({
      where: { id: reportId },
      data: { status: "ACTIONED" },
    });
    await tx.poll.update({
      where: { id: report.pollId },
      data: { isBlocked: true, status: "CLOSED", closedAt: new Date() },
    });
    if (report.poll.ownerId) {
      await tx.user.update({
        where: { id: report.poll.ownerId },
        data: { isBanned: true },
      });
    }
    await tx.auditLog.create({
      data: {
        pollId: report.pollId,
        actorId: adminId,
        action: "CREATOR_BANNED",
        meta: { reportId, bannedOwnerId: report.poll.ownerId } as object,
      },
    });
    return { id: updated.id, status: updated.status, action };
  });
}

/**
 * Flags suspicious votes (clustered >= 5 votes from the same ipHash) with `flaggedAt`
 * without deleting votes, then recomputes Option.voteCount & Poll.totalVotes excluding flagged rows.
 */
export async function markSuspiciousVotes(
  idOrCode: string,
  viewer: Viewer,
  adminKey: string | null,
): Promise<{ flaggedCount: number; totalVotes: number }> {
  const poll = await requireOwnerOrAdminKey(idOrCode, viewer, adminKey);
  const now = new Date();

  return db.$transaction(async (tx) => {
    // Group votes by ipHash to find clusters (>= 5 votes from same ipHash)
    const votes = await tx.vote.findMany({
      where: { pollId: poll.id },
      select: { id: true, ipHash: true },
    });

    const byIp = new Map<string, string[]>();
    for (const v of votes) {
      if (!v.ipHash) continue;
      const arr = byIp.get(v.ipHash) ?? [];
      arr.push(v.id);
      byIp.set(v.ipHash, arr);
    }

    const suspiciousVoteIds: string[] = [];
    for (const ids of byIp.values()) {
      if (ids.length >= 5) {
        suspiciousVoteIds.push(...ids);
      }
    }

    if (suspiciousVoteIds.length > 0) {
      await tx.voteChoice.updateMany({
        where: {
          voteId: { in: suspiciousVoteIds },
          flaggedAt: null,
        },
        data: { flaggedAt: now },
      });
    }

    // Recompute non-flagged vote counts cleanly from VoteChoice
    const unflaggedChoices = await tx.voteChoice.findMany({
      where: {
        vote: { pollId: poll.id },
        flaggedAt: null,
      },
      select: { voteId: true, optionId: true },
    });

    const flaggedChoiceVoteIds = await tx.voteChoice.findMany({
      where: {
        vote: { pollId: poll.id },
        flaggedAt: { not: null },
      },
      select: { voteId: true },
      distinct: ["voteId"],
    });

    const optionCounts = new Map<string, number>();
    const validVoteIds = new Set<string>();
    for (const c of unflaggedChoices) {
      validVoteIds.add(c.voteId);
      if (c.optionId) {
        optionCounts.set(c.optionId, (optionCounts.get(c.optionId) ?? 0) + 1);
      }
    }

    for (const opt of poll.options) {
      await tx.option.update({
        where: { id: opt.id },
        data: { voteCount: optionCounts.get(opt.id) ?? 0 },
      });
    }

    const flaggedCount = flaggedChoiceVoteIds.length;
    const totalVotes = validVoteIds.size;

    await tx.poll.update({
      where: { id: poll.id },
      data: {
        totalVotes,
        flaggedVotesCount: flaggedCount,
        version: { increment: 1 },
      },
    });

    await tx.auditLog.create({
      data: {
        pollId: poll.id,
        actorId: viewer.kind === "user" ? viewer.userId : null,
        action: "SUSPICIOUS_VOTES_FLAGGED",
        meta: { flaggedCount, totalVotes } as object,
      },
    });

    return { flaggedCount, totalVotes };
  });
}
