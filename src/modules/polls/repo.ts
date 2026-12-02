import type { PollStatus, PollType, Prisma, ResultsVisibility } from "@prisma/client";
import { db } from "@/lib/db";
import type { DashboardSort, DashboardStatusFilter } from "@/modules/polls/schema";

export interface CreatePollRepoInput {
  code: string;
  ownerId: string | null;
  adminKeyHash: string | null;
  question: string;
  description: string | null;
  type: PollType;
  maxSelections: number;
  maxEntries?: number;
  allowUpvotes?: boolean;
  blockedTerms?: string[];
  roundsMode?: boolean;
  quizMode?: boolean;
  roundDurationSec?: number;
  revealDelaySec?: number;
  embedEnabled?: boolean;
  allowedOrigins?: string[];
  hideBranding?: boolean;
  underReview?: boolean;
  isBlocked?: boolean;
  suspicionScore?: number;
  flaggedVotesCount?: number;
  status: PollStatus;
  resultsVisibility: ResultsVisibility;
  requireLogin: boolean;
  allowAnonymousName: boolean;
  opensAt: Date | null;
  closesAt: Date | null;
  options: Array<{ label: string; position: number; color: string; isCorrect?: boolean }>;
  auditMeta: Record<string, unknown>;
}

export interface OptionRow {
  id: string;
  pollId: string;
  label: string;
  position: number;
  color: string | null;
  isCorrect?: boolean;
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
  maxEntries?: number;
  allowUpvotes?: boolean;
  answersLocked?: boolean;
  blockedTerms?: string[];
  roundsMode?: boolean;
  quizMode?: boolean;
  roundDurationSec?: number;
  revealDelaySec?: number;
  embedEnabled?: boolean;
  allowedOrigins?: string[];
  hideBranding?: boolean;
  underReview?: boolean;
  isBlocked?: boolean;
  suspicionScore?: number;
  flaggedVotesCount?: number;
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
  maxEntries: true,
  allowUpvotes: true,
  answersLocked: true,
  blockedTerms: true,
  roundsMode: true,
  quizMode: true,
  roundDurationSec: true,
  revealDelaySec: true,
  embedEnabled: true,
  allowedOrigins: true,
  hideBranding: true,
  underReview: true,
  isBlocked: true,
  suspicionScore: true,
  flaggedVotesCount: true,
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

export async function getPollByIdOrCodeWithOptions(
  idOrCode: string,
): Promise<PollWithOptions | null> {
  return db.poll.findFirst({
    where: {
      OR: [{ id: idOrCode }, { code: idOrCode }],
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
        maxEntries: input.maxEntries ?? 3,
        allowUpvotes: input.allowUpvotes ?? false,
        blockedTerms: input.blockedTerms ?? [],
        roundsMode: input.roundsMode ?? false,
        quizMode: input.quizMode ?? false,
        roundDurationSec: input.roundDurationSec ?? 30,
        revealDelaySec: input.revealDelaySec ?? 3,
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

export async function getPollByIdOrCodeEvenDeleted(
  idOrCode: string,
): Promise<(PollWithOptions & { adminKeyHash: string | null }) | null> {
  return db.poll.findFirst({
    where: {
      OR: [{ id: idOrCode }, { code: idOrCode }],
    },
    select: {
      ...pollWithOptionsSelect,
      adminKeyHash: true,
    },
  });
}

export async function listPollsForDashboard(params: {
  ownerId: string;
  status?: DashboardStatusFilter;
  q?: string;
  sort?: DashboardSort;
  limit?: number;
  cursor?: string;
  now?: Date;
}): Promise<PaginatedPollsResult> {
  const limit = Math.min(Math.max(params.limit ?? 20, 1), 100);
  const now = params.now ?? new Date();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const statusFilter = params.status ?? "ALL";

  const where: Prisma.PollWhereInput = {
    ownerId: params.ownerId,
  };

  if (statusFilter === "TRASH") {
    where.deletedAt = { not: null, gte: thirtyDaysAgo };
  } else {
    where.deletedAt = null;
    if (statusFilter === "LIVE") {
      where.status = "OPEN";
      where.OR = [{ closesAt: null }, { closesAt: { gt: now } }];
    } else if (statusFilter === "SCHEDULED") {
      where.status = "DRAFT";
    } else if (statusFilter === "CLOSED") {
      where.OR = [
        { status: "CLOSED" },
        { status: "OPEN", closesAt: { lte: now } },
      ];
    }
  }

  const trimmedQ = params.q?.trim();
  if (trimmedQ) {
    const searchCond: Prisma.PollWhereInput = {
      OR: [
        { question: { contains: trimmedQ, mode: "insensitive" } },
        { code: { contains: trimmedQ, mode: "insensitive" } },
      ],
    };
    where.AND = Array.isArray(where.AND) ? [...where.AND, searchCond] : [searchCond];
  }

  let orderBy: Prisma.PollOrderByWithRelationInput[];
  switch (params.sort) {
    case "most_votes":
      orderBy = [{ totalVotes: "desc" }, { createdAt: "desc" }, { id: "desc" }];
      break;
    case "closing_soon":
      orderBy = [{ closesAt: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }, { id: "desc" }];
      break;
    case "newest":
    default:
      orderBy = [{ createdAt: "desc" }, { id: "desc" }];
      break;
  }

  const rows = await db.poll.findMany({
    where,
    take: limit + 1,
    ...(params.cursor ? { cursor: { id: params.cursor }, skip: 1 } : {}),
    orderBy,
    select: pollWithOptionsSelect,
  });

  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items.at(-1);
  const nextCursor = hasMore && last ? last.id : null;

  return { items, nextCursor, hasMore };
}

export async function getDashboardSummary(
  ownerId: string,
  now: Date = new Date(),
): Promise<{
  totalPolls: number;
  totalVotesThisWeek: number;
  livePollsNow: number;
}> {
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  const [totalPolls, livePollsNow, totalVotesThisWeek] = await Promise.all([
    db.poll.count({
      where: { ownerId, deletedAt: null },
    }),
    db.poll.count({
      where: {
        ownerId,
        deletedAt: null,
        status: "OPEN",
        OR: [{ closesAt: null }, { closesAt: { gt: now } }],
      },
    }),
    db.vote.count({
      where: {
        createdAt: { gte: weekAgo },
        poll: { ownerId, deletedAt: null },
      },
    }),
  ]);

  return { totalPolls, totalVotesThisWeek, livePollsNow };
}

export async function listOpenPollIdsByOwner(
  ownerId: string,
  now: Date = new Date(),
): Promise<string[]> {
  const rows = await db.poll.findMany({
    where: {
      ownerId,
      deletedAt: null,
      status: "OPEN",
      OR: [{ closesAt: null }, { closesAt: { gt: now } }],
    },
    select: { id: true },
    take: 200,
    orderBy: { createdAt: "desc" },
  });
  return rows.map((r) => r.id);
}

export async function listAuditLogsForPoll(
  pollId: string,
  limit = 50,
): Promise<
  Array<{
    id: string;
    pollId: string | null;
    actorId: string | null;
    action: string;
    meta: unknown;
    createdAt: Date;
  }>
> {
  return db.auditLog.findMany({
    where: { pollId },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(limit, 1), 100),
    select: {
      id: true,
      pollId: true,
      actorId: true,
      action: true,
      meta: true,
      createdAt: true,
    },
  });
}
