import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { env } from "@/config/env";
import {
  CastVoteInputSchema,
  type CastVoteInput,
  type CastVoteResult,
  type PollPublic,
  type PollViewer,
  type RankedRound,
  type ResultsSnapshot,
} from "@/contracts";
import { db } from "@/lib/db";
import { AppError, conflict, gone, notFound, unauthorized, validation } from "@/lib/errors";
import type { Viewer } from "@/lib/http";
import { getRealtimeAdapter, type RealtimeAdapter } from "@/lib/realtime";
import { redisStore } from "@/lib/redis";
import type { PollWithOptions } from "@/modules/polls/repo";
import { canSeeResults, computeEffectiveStatus } from "@/modules/polls/visibility";
import { computeInstantRunoff } from "./irv";
import { getRankedBallotsForPoll, incrementVoteCounts } from "./repo";
import { computeLargestRemainderPercentages } from "./rounding";

/**
 * Duplicate Prevention Layers:
 * - Layer 1 (Authoritative): PostgreSQL UNIQUE (pollId, voterId) constraint.
 * - Layer 2: Signed httpOnly `pp_voter` cookie (clearing cookies creates a new voter, acceptable for casual polls).
 * - Layer 3: Optional per-poll `requireLogin` + sliding-window IP/UA rate limiting.
 * - Layer 4: `Idempotency-Key` header so retried requests replay the original receipt.
 */
export function resolveStoredVoterId(viewer: Viewer): string {
  if (viewer.kind === "user") {
    return viewer.userId;
  }
  return crypto
    .createHmac("sha256", env.VOTER_COOKIE_SECRET)
    .update(`voter-id:${viewer.voterId}`)
    .digest("hex");
}

function getDailySalt(): string {
  const day = new Date().toISOString().slice(0, 10);
  return `${env.VOTER_COOKIE_SECRET}:${day}`;
}

export function hashIpDaily(ip: string): string {
  return crypto.createHmac("sha256", getDailySalt()).update(ip).digest("hex");
}

export function hashUserAgentDaily(ua: string): string {
  return crypto.createHmac("sha256", getDailySalt()).update(ua).digest("hex");
}

export function isOwnerOrAdmin(
  poll: { ownerId: string | null; adminKeyHash: string | null },
  viewer: Viewer,
  adminKey: string | null,
): boolean {
  if (viewer.kind === "user" && poll.ownerId && poll.ownerId === viewer.userId) {
    return true;
  }
  if (adminKey && poll.adminKeyHash) {
    const incomingHash = crypto.createHash("sha256").update(adminKey).digest("hex");
    const a = Buffer.from(incomingHash, "utf8");
    const b = Buffer.from(poll.adminKeyHash, "utf8");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  return false;
}

export function buildResultsSnapshot(poll: PollWithOptions, now: Date = new Date()): ResultsSnapshot {
  const effectiveStatus = computeEffectiveStatus(poll, now);
  const total = poll.totalVotes;
  const largestRemainder =
    poll.type === "MULTIPLE"
      ? null
      : computeLargestRemainderPercentages(
          poll.options.map((opt) => ({ id: opt.id, count: opt.voteCount })),
        );

  return {
    pollId: poll.id,
    pollType: poll.type,
    status: effectiveStatus,
    totalVotes: total,
    options: poll.options.map((opt) => ({
      id: opt.id,
      label: opt.label,
      count: opt.voteCount,
      percent:
        largestRemainder !== null
          ? (largestRemainder.get(opt.id) ?? 0)
          : total > 0
            ? Math.min(100, Math.round((opt.voteCount / total) * 1000) / 10)
            : 0,
    })),
    updatedAt: poll.updatedAt.toISOString(),
    version: poll.version,
  };
}

export async function buildResultsSnapshotWithIrv(
  poll: PollWithOptions,
  now: Date = new Date(),
): Promise<ResultsSnapshot> {
  const base = buildResultsSnapshot(poll, now);
  if (poll.type !== "RANKED") {
    return base;
  }

  const cacheKey = `irv:${poll.id}:${poll.version}`;
  try {
    const cached = await redisStore.get(cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached) as {
        rankedRounds: RankedRound[];
        winnerOptionId: string | null;
      };
      return {
        ...base,
        rankedRounds: parsed.rankedRounds,
        winnerOptionId: parsed.winnerOptionId,
      };
    }
  } catch {
    // Ignore Redis cache read error and recompute cleanly from Postgres
  }

  const ballots = await getRankedBallotsForPoll(poll.id);
  const irv = computeInstantRunoff(
    ballots,
    poll.options.map((o) => ({ id: o.id, position: o.position, label: o.label })),
  );

  const cachedPayload = {
    rankedRounds: irv.rounds,
    winnerOptionId: irv.winner,
  };
  await redisStore.set(cacheKey, JSON.stringify(cachedPayload), 3600).catch(() => {});

  return {
    ...base,
    rankedRounds: cachedPayload.rankedRounds,
    winnerOptionId: cachedPayload.winnerOptionId,
  };
}

function validateInputAgainstPoll(
  input: CastVoteInput,
  poll: PollWithOptions,
): Array<{ optionId?: string; rank?: number; text?: string }> {
  const optionSet = new Set(poll.options.map((o) => o.id));

  if (poll.type === "SINGLE") {
    if (input.kind !== "single") {
      throw validation("This poll requires a single-choice vote", [
        { path: "kind", message: "Expected kind 'single'", code: "custom" },
      ]);
    }
    if (!optionSet.has(input.optionId)) {
      throw new AppError({
        code: "OPTION_INVALID",
        status: 422,
        title: "Invalid Option",
        detail: "Selected option does not belong to this poll",
        fieldErrors: [{ path: "optionId", message: "Invalid optionId", code: "custom" }],
      });
    }
    return [{ optionId: input.optionId }];
  }

  if (poll.type === "MULTIPLE") {
    if (input.kind !== "multiple") {
      throw validation("This poll requires a multiple-choice vote", [
        { path: "kind", message: "Expected kind 'multiple'", code: "custom" },
      ]);
    }
    if (input.optionIds.length > poll.maxSelections) {
      throw new AppError({
        code: "TOO_MANY_SELECTIONS",
        status: 422,
        title: "Too Many Selections",
        detail: `You can select at most ${poll.maxSelections} option(s)`,
        fieldErrors: [
          {
            path: "optionIds",
            message: `Select at most ${poll.maxSelections} options`,
            code: "too_big",
          },
        ],
      });
    }
    for (const id of input.optionIds) {
      if (!optionSet.has(id)) {
        throw new AppError({
          code: "OPTION_INVALID",
          status: 422,
          title: "Invalid Option",
          detail: "One or more selected options do not belong to this poll",
          fieldErrors: [{ path: "optionIds", message: "Invalid optionId", code: "custom" }],
        });
      }
    }
    return input.optionIds.map((optionId) => ({ optionId }));
  }

  if (poll.type === "RANKED") {
    if (input.kind !== "ranked") {
      throw validation("This poll requires a ranked-choice vote", [
        { path: "kind", message: "Expected kind 'ranked'", code: "custom" },
      ]);
    }
    for (const id of input.ranking) {
      if (!optionSet.has(id)) {
        throw new AppError({
          code: "OPTION_INVALID",
          status: 422,
          title: "Invalid Option",
          detail: "One or more ranked options do not belong to this poll",
          fieldErrors: [{ path: "ranking", message: "Invalid optionId", code: "custom" }],
        });
      }
    }
    return input.ranking.map((optionId, idx) => ({ optionId, rank: idx + 1 }));
  }

  // WORDCLOUD / FREETEXT
  if (input.kind !== "text") {
    throw validation("This poll requires a text response", [
      { path: "kind", message: "Expected kind 'text'", code: "custom" },
    ]);
  }
  return [{ text: input.text }];
}

export function createVoteService(realtime: RealtimeAdapter = getRealtimeAdapter()) {
  return {
    async getPollForViewer(
      idOrCode: string,
      viewer: Viewer,
      adminKey: string | null,
    ): Promise<{ poll: PollPublic; isOwner: boolean; version: number }> {
      const record = await db.poll.findFirst({
        where: { OR: [{ id: idOrCode }, { code: idOrCode }] },
        include: {
          options: { orderBy: { position: "asc" } },
        },
      });

      if (!record) {
        throw notFound("Poll not found", "POLL_NOT_FOUND");
      }
      if (record.deletedAt) {
        throw gone("Poll has been deleted");
      }

      const now = new Date();
      const effectiveStatus = computeEffectiveStatus(record, now);
      const owner = isOwnerOrAdmin(record, viewer, adminKey);
      const storedVoterId = resolveStoredVoterId(viewer);

      const existingVote = await db.vote.findUnique({
        where: {
          pollId_voterId: {
            pollId: record.id,
            voterId: storedVoterId,
          },
        },
        include: {
          choices: {
            orderBy: { rank: "asc" },
            select: { optionId: true },
          },
        },
      });

      const hasVoted = Boolean(existingVote);
      const votedOptionIds = (existingVote?.choices ?? [])
        .map((c) => c.optionId)
        .filter((id): id is string => typeof id === "string");

      const visibility = canSeeResults(record, { hasVoted, isOwner: owner }, now);

      const pollPublic: PollPublic = {
        id: record.id,
        code: record.code,
        question: record.question,
        description: record.description,
        type: record.type,
        maxSelections: record.maxSelections,
        status: effectiveStatus,
        options: record.options.map((o) => ({
          id: o.id,
          label: o.label,
          position: o.position,
          color: o.color,
        })),
        resultsVisibility: record.resultsVisibility,
        requireLogin: record.requireLogin,
        closesAt: record.closesAt ? record.closesAt.toISOString() : null,
        totalVotes: visibility.allowed ? record.totalVotes : null,
        viewer: {
          hasVoted,
          canSeeResults: visibility.allowed,
          votedOptionIds,
        },
      };

      return { poll: pollPublic, isOwner: owner, version: record.version };
    },

    async getPollResults(
      idOrCode: string,
      viewer: Viewer,
      adminKey: string | null,
    ): Promise<{ snapshot: ResultsSnapshot; isOwner: boolean; isPublicAlways: boolean }> {
      const record = await db.poll.findFirst({
        where: { OR: [{ id: idOrCode }, { code: idOrCode }] },
        include: {
          options: { orderBy: { position: "asc" } },
        },
      });

      if (!record) {
        throw notFound("Poll not found", "POLL_NOT_FOUND");
      }
      if (record.deletedAt) {
        throw gone("Poll has been deleted");
      }

      const now = new Date();
      const owner = isOwnerOrAdmin(record, viewer, adminKey);
      const storedVoterId = resolveStoredVoterId(viewer);

      const existingVote = await db.vote.findUnique({
        where: {
          pollId_voterId: {
            pollId: record.id,
            voterId: storedVoterId,
          },
        },
        select: { id: true },
      });

      const visibility = canSeeResults(
        record,
        { hasVoted: Boolean(existingVote), isOwner: owner },
        now,
      );

      if (!visibility.allowed) {
        throw new AppError({
          code: "RESULTS_HIDDEN",
          status: 403,
          title: "Results Hidden",
          detail: `Results are currently hidden (${visibility.reason ?? "RESTRICTED"})`,
        });
      }

      return {
        snapshot: await buildResultsSnapshotWithIrv(record, now),
        isOwner: owner,
        isPublicAlways: record.resultsVisibility === "ALWAYS",
      };
    },

    async castVote(
      idOrCode: string,
      rawInput: unknown,
      viewer: Viewer,
      requestMeta: { ip: string; userAgent: string; requestId: string; receivedAt?: Date },
    ): Promise<CastVoteResult> {
      const input = CastVoteInputSchema.parse(rawInput);
      const now = new Date();
      const receivedAt = requestMeta.receivedAt ?? now;
      const storedVoterId = resolveStoredVoterId(viewer);

      let updatedPoll: PollWithOptions;
      let voteId = "";
      let chosenOptionIds: string[] = [];

      try {
        const txResult = await db.$transaction(async (tx) => {
          const poll = await tx.poll.findFirst({
            where: {
              OR: [{ id: idOrCode }, { code: idOrCode }],
            },
            include: {
              options: { orderBy: { position: "asc" } },
            },
          });

          if (!poll) {
            throw notFound("Poll not found", "POLL_NOT_FOUND");
          }
          if (poll.deletedAt) {
            throw gone("Poll has been deleted");
          }

          // Late-vote grace: accept a vote if received before closesAt or within 2s grace
          const graceNow = new Date(receivedAt.getTime() - 2000);
          const effectiveStatus =
            poll.status === "CLOSED"
              ? "CLOSED"
              : computeEffectiveStatus(poll, graceNow);
          if (effectiveStatus === "DRAFT") {
            throw new AppError({
              code: "POLL_NOT_OPEN_YET",
              status: 409,
              title: "Poll Not Open Yet",
              detail: "This poll is not open for voting yet",
            });
          }
          if (effectiveStatus === "CLOSED") {
            throw new AppError({
              code: "POLL_CLOSED",
              status: 409,
              title: "Poll Closed",
              detail: "This poll is closed and no longer accepting votes",
            });
          }

          if (poll.requireLogin && viewer.kind !== "user") {
            throw unauthorized("Sign in is required to vote in this poll");
          }

          const choices = validateInputAgainstPoll(input, poll);
          const optionIds = choices
            .map((c) => c.optionId)
            .filter((id): id is string => typeof id === "string");
          // For RANKED polls, Option.voteCount stores Round-1 first-preference counts
          const optionIdsForCount =
            poll.type === "RANKED"
              ? optionIds.slice(0, 1)
              : optionIds;

          const createdVote = await tx.vote.create({
            data: {
              pollId: poll.id,
              voterId: storedVoterId,
              userId: viewer.kind === "user" ? viewer.userId : null,
              ipHash: hashIpDaily(requestMeta.ip),
              userAgentHash: hashUserAgentDaily(requestMeta.userAgent),
              choices: {
                create: choices.map((c) => ({
                  optionId: c.optionId ?? null,
                  rank: c.rank ?? null,
                  text: c.text ?? null,
                  normalizedText: c.text ? c.text.trim().toLowerCase() : null,
                })),
              },
            },
            select: { id: true },
          });

          await incrementVoteCounts(tx, { pollId: poll.id, optionIds: optionIdsForCount });

          const refreshed = await tx.poll.findUnique({
            where: { id: poll.id },
            include: {
              options: { orderBy: { position: "asc" } },
            },
          });

          if (!refreshed) {
            throw notFound("Poll not found", "POLL_NOT_FOUND");
          }

          return {
            voteId: createdVote.id,
            poll: refreshed,
            optionIds,
          };
        });

        updatedPoll = txResult.poll;
        voteId = txResult.voteId;
        chosenOptionIds = txResult.optionIds;
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
          throw conflict("You have already voted in this poll", "ALREADY_VOTED");
        }
        throw err;
      }

      const snapshot = await buildResultsSnapshotWithIrv(updatedPoll, now);

      // Publish after commit; failures are logged and never fail the vote
      try {
        await realtime.publish(`results:${updatedPoll.id}`, {
          id: String(updatedPoll.version),
          type: "results",
          ts: now.toISOString(),
          payload: snapshot,
        });
      } catch (err) {
        console.error("Failed to publish vote update to Redis:", err);
      }

      const isOwner = updatedPoll.ownerId !== null && viewer.kind === "user" && updatedPoll.ownerId === viewer.userId;
      const visibility = canSeeResults(updatedPoll, { hasVoted: true, isOwner }, now);

      const viewerState: PollViewer = {
        hasVoted: true,
        canSeeResults: visibility.allowed,
        votedOptionIds: chosenOptionIds,
      };

      return {
        voteId,
        results: visibility.allowed ? snapshot : null,
        viewer: viewerState,
      };
    },
  };
}

export const voteService = createVoteService();
