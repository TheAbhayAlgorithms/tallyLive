import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { env } from "@/config/env";
import { CreatePollInputSchema, type CreatePollInput, type PollAdmin } from "@/contracts";
import { db } from "@/lib/db";
import { forbidden } from "@/lib/errors";
import type { Viewer } from "@/lib/http";
import { generatePollCode } from "@/lib/ids/code";
import { getOptionColor } from "./palette";
import {
  countOpenPollsByOwner,
  createPollInTransaction,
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

export function createPollService(deps: PollServiceDeps = defaultDeps) {
  return {
    async createPoll(
      rawInput: unknown,
      viewer: Viewer,
      requestMeta: { requestId: string },
    ): Promise<CreatePollResult> {
      const input: CreatePollInput = CreatePollInputSchema.parse(rawInput);

      const ownerId = viewer.kind === "user" ? viewer.userId : null;
      if (ownerId) {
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

      const adminUrl = adminKey
        ? `${deps.appUrl}/p/${created.code}/admin#key=${adminKey}`
        : `${deps.appUrl}/p/${created.code}/admin`;

      const pollAdmin: CreatePollResult = {
        id: created.id,
        code: created.code,
        question: created.question,
        description: created.description,
        type: created.type,
        status: created.status,
        options: created.options.map((o) => ({
          id: o.id,
          label: o.label,
          position: o.position,
          color: o.color,
        })),
        resultsVisibility: created.resultsVisibility,
        closesAt: created.closesAt ? created.closesAt.toISOString() : null,
        totalVotes: created.totalVotes,
        viewer: {
          hasVoted: false,
          canSeeResults: true,
          votedOptionIds: [],
        },
        ownerId: created.ownerId,
        createdAt: created.createdAt.toISOString(),
        reportCount: 0,
        adminUrl,
        ...(adminKey ? { adminKey } : {}),
      };

      return pollAdmin;
    },
  };
}

export const pollService = createPollService();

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
