import type { PollStatus, PollType, ResultsVisibility } from "@prisma/client";
import { db } from "@/lib/db";

export interface CreatePollRepoInput {
  code: string;
  ownerId: string | null;
  adminKeyHash: string | null;
  question: string;
  description: string | null;
  type: PollType;
  maxSelections: number;
  status: PollStatus;
  resultsVisibility: ResultsVisibility;
  requireLogin: boolean;
  allowAnonymousName: boolean;
  opensAt: Date | null;
  closesAt: Date | null;
  options: Array<{ label: string; position: number; color: string }>;
  auditMeta: Record<string, unknown>;
}

export interface OptionRow {
  id: string;
  pollId: string;
  label: string;
  position: number;
  color: string | null;
  voteCount: number;
}

export interface PollWithOptions {
  id: string;
  code: string;
  ownerId: string | null;
  question: string;
  description: string | null;
  type: PollType;
  maxSelections: number;
  status: PollStatus;
  resultsVisibility: ResultsVisibility;
  requireLogin: boolean;
  allowAnonymousName: boolean;
  opensAt: Date | null;
  closesAt: Date | null;
  closedAt: Date | null;
  totalVotes: number;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
  options: OptionRow[];
}

export interface PaginatedPollsResult {
  items: PollWithOptions[];
  nextCursor: string | null;
  hasMore: boolean;
}

const pollWithOptionsSelect = {
  id: true,
  code: true,
  ownerId: true,
  question: true,
  description: true,
  type: true,
  maxSelections: true,
  status: true,
  resultsVisibility: true,
  requireLogin: true,
  allowAnonymousName: true,
  opensAt: true,
  closesAt: true,
  closedAt: true,
  totalVotes: true,
  version: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
  options: {
    orderBy: { position: "asc" as const },
    select: {
      id: true,
      pollId: true,
      label: true,
      position: true,
      color: true,
      voteCount: true,
    },
  },
};

export async function getPollByCodeWithOptions(code: string): Promise<PollWithOptions | null> {
  return db.poll.findFirst({
    where: {
      code,
      deletedAt: null,
    },
    select: pollWithOptionsSelect,
  });
}

export async function getPollByIdWithOptions(id: string): Promise<PollWithOptions | null> {
  return db.poll.findFirst({
    where: {
      id,
      deletedAt: null,
    },
    select: pollWithOptionsSelect,
  });
}

export async function listPollsByOwner(params: {
  ownerId: string;
  limit?: number;
  cursor?: string;
}): Promise<PaginatedPollsResult> {
  const limit = Math.min(Math.max(params.limit ?? 20, 1), 50);

  const rows = await db.poll.findMany({
    where: {
      ownerId: params.ownerId,
      deletedAt: null,
    },
    take: limit + 1,
    ...(params.cursor ? { cursor: { id: params.cursor }, skip: 1 } : {}),
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: pollWithOptionsSelect,
  });

  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items.at(-1);
  const nextCursor = hasMore && last ? last.id : null;

  return { items, nextCursor, hasMore };
}

export async function countOpenPollsByOwner(ownerId: string): Promise<number> {
  return db.poll.count({
    where: {
      ownerId,
      status: "OPEN",
      deletedAt: null,
    },
  });
}

export async function createPollInTransaction(
  input: CreatePollRepoInput,
): Promise<PollWithOptions> {
  return db.$transaction(async (tx) => {
    const poll = await tx.poll.create({
      data: {
        code: input.code,
        ownerId: input.ownerId,
        adminKeyHash: input.adminKeyHash,
        question: input.question,
        description: input.description,
        type: input.type,
        maxSelections: input.maxSelections,
        status: input.status,
        resultsVisibility: input.resultsVisibility,
        requireLogin: input.requireLogin,
        allowAnonymousName: input.allowAnonymousName,
        opensAt: input.opensAt,
        closesAt: input.closesAt,
        options: {
          create: input.options,
        },
      },
      select: pollWithOptionsSelect,
    });

    await tx.auditLog.create({
      data: {
        pollId: poll.id,
        actorId: input.ownerId,
        action: "POLL_CREATED",
        meta: input.auditMeta as object,
      },
    });

    return poll;
  });
}

export async function closeExpiredPolls(now: Date = new Date()): Promise<{ count: number }> {
  const result = await db.poll.updateMany({
    where: {
      status: "OPEN",
      deletedAt: null,
      closesAt: {
        lte: now,
      },
    },
    data: {
      status: "CLOSED",
      closedAt: now,
      version: { increment: 1 },
    },
  });

  return { count: result.count };
}
