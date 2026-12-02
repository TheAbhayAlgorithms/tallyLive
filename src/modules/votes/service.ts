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
import {
  AppError,
  conflict,
  forbidden,
  gone,
  notFound,
  unauthorized,
  validation,
} from "@/lib/errors";
import type { Viewer } from "@/lib/http";
import { getRealtimeAdapter, type RealtimeAdapter } from "@/lib/realtime";
import { redis, redisStore } from "@/lib/redis";
import { requireOwnerOrAdminKey } from "@/modules/auth/guards";
import { recordVoteAnomalySignal } from "@/modules/moderation/anomaly";
import { checkText } from "@/modules/moderation/filter";
import type { PollWithOptions } from "@/modules/polls/repo";
import { canSeeResults, computeEffectiveStatus } from "@/modules/polls/visibility";
import { computeInstantRunoff } from "./irv";
import {
  getRankedBallotsForPoll,
  getVisibleFreeTextAnswersForPoll,
  getVisibleWordChoicesForPoll,
  incrementVoteCounts,
} from "./repo";
import { computeLargestRemainderPercentages } from "./rounding";
import { aggregateWordCloudEntries, normalizeWordEntry } from "./text";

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
  viewerVoterId?: string,
): Promise<ResultsSnapshot> {
  const base = buildResultsSnapshot(poll, now);

  let correctOptionIds: string[] | undefined;
  if (poll.quizMode) {
    const isClosed = computeEffectiveStatus(poll, now) === "CLOSED";
    const revealedRound = isClosed
      ? true
      : Boolean(
          await db.round.findFirst({
            where: { pollId: poll.id, status: { in: ["REVEALED", "CLOSED"] } },
            select: { id: true },
          }),
        );
    if (revealedRound) {
      correctOptionIds = poll.options.filter((o) => o.isCorrect).map((o) => o.id);
    }
  }

  if (poll.type === "WORDCLOUD") {
    // Rebuild/read from Postgres (and warm Redis sorted set words:{pollId} on cache miss)
    const rows = await getVisibleWordChoicesForPoll(poll.id);
    const words = aggregateWordCloudEntries(rows, 60);
    try {
      const zkey = `words:${poll.id}`;
      const existingCard = await redis.zcard(zkey);
      if (existingCard === 0 && words.length > 0) {
        const pipe = redis.pipeline();
        for (const w of words) {
          pipe.zadd(zkey, w.count, w.text);
        }
        pipe.expire(zkey, 3600);
        await pipe.exec();
      }
    } catch {
      // Fail-open if Redis is unavailable; Postgres is authoritative
    }
    return {
      ...base,
      words,
    };
  }

  if (poll.type === "FREETEXT") {
    const answers = await getVisibleFreeTextAnswersForPoll(poll.id, viewerVoterId);
    return {
      ...base,
      answers,
    };
  }

  if (poll.type !== "RANKED") {
    return {
      ...base,
      ...(correctOptionIds ? { correctOptionIds } : {}),
    };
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
    ...(correctOptionIds ? { correctOptionIds } : {}),
  };
}

function validateInputAgainstPoll(
  input: CastVoteInput,
  poll: PollWithOptions,
): Array<{ optionId?: string; rank?: number; text?: string; normalizedText?: string }> {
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

  if (poll.answersLocked) {
    throw conflict("New answers are locked by the poll creator", "POLL_CLOSED");
  }

  const rawEntries = input.texts && input.texts.length > 0
    ? input.texts
    : input.text
      ? [input.text]
      : [];

  if (poll.type === "WORDCLOUD") {
    const maxEntries = poll.maxEntries ?? 3;
    if (rawEntries.length === 0 || rawEntries.length > maxEntries) {
      throw validation(
        `Submit between 1 and ${maxEntries} word-cloud entries`,
        [
          {
            path: "texts",
            message: `Submit between 1 and ${maxEntries} entries`,
            code: "too_big",
          },
        ],
      );
    }

    const seen = new Set<string>();
    const choices: Array<{ text: string; normalizedText: string }> = [];

    for (let i = 0; i < rawEntries.length; i++) {
      const raw = rawEntries[i] ?? "";
      if (raw.length > 30) {
        throw validation("Each word-cloud entry must be at most 30 characters", [
          {
            path: `texts.${i}`,
            message: "Must be at most 30 characters",
            code: "too_big",
          },
        ]);
      }

      const norm = normalizeWordEntry(raw);
      if (!norm) {
        throw validation("Enter a valid word or short phrase", [
          {
            path: `texts.${i}`,
            message: "Emoji-only or empty entries are not allowed",
            code: "custom",
          },
        ]);
      }

      const mod = checkText(raw, { blockedTerms: poll.blockedTerms });
      if (!mod.ok) {
        throw new AppError({
          code: "CONTENT_REJECTED",
          status: 422,
          title: "Content Rejected",
          detail: "Entry contains disallowed content",
          fieldErrors: [
            {
              path: `texts.${i}`,
              message: "Entry violates content guidelines",
              code: "CONTENT_REJECTED",
            },
          ],
        });
      }

      if (!seen.has(norm.canonical)) {
        seen.add(norm.canonical);
        choices.push({
          text: norm.display,
          normalizedText: norm.canonical,
        });
      }
    }

    if (choices.length === 0) {
      throw validation("Provide at least 1 valid word-cloud entry", [
        { path: "texts", message: "No valid entries provided", code: "custom" },
      ]);
    }
    return choices;
  }

  // FREETEXT: 1 answer up to 280 chars
  const singleText = (rawEntries[0] ?? "").trim();
  if (!singleText || singleText.length > 280) {
    throw validation("Answer must be between 1 and 280 characters", [
      {
        path: "text",
        message: "Must be between 1 and 280 characters",
        code: "custom",
      },
    ]);
  }
  const mod = checkText(singleText, { blockedTerms: poll.blockedTerms });
  if (!mod.ok) {
    throw new AppError({
      code: "CONTENT_REJECTED",
      status: 422,
      title: "Content Rejected",
      detail: "Answer contains disallowed content",
      fieldErrors: [
        {
          path: "text",
          message: "Answer violates content guidelines",
          code: "CONTENT_REJECTED",
        },
      ],
    });
  }
  return [{ text: singleText, normalizedText: singleText.toLowerCase() }];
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
      if (record.deletedAt || record.isBlocked) {
        throw gone("This poll is unavailable");
      }

      const now = new Date();
      const effectiveStatus = computeEffectiveStatus(record, now);
      const owner = isOwnerOrAdmin(record, viewer, adminKey);
      const storedVoterId = resolveStoredVoterId(viewer);

      const activeRound = record.roundsMode
        ? await db.round.findFirst({
            where: { pollId: record.id, status: { in: ["ACTIVE", "REVEALED"] } },
            orderBy: { index: "desc" },
            select: { id: true, status: true },
          })
        : null;

      const existingVote = await db.vote.findFirst({
        where: {
          pollId: record.id,
          voterId: storedVoterId,
          ...(activeRound ? { roundId: activeRound.id } : { roundId: null }),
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

      const baseVisibility = canSeeResults(record, { hasVoted, isOwner: owner }, now);
      const antiCopyingLocked = Boolean(
        record.roundsMode && activeRound?.status === "ACTIVE" && !owner,
      );
      const canSee = baseVisibility.allowed && !antiCopyingLocked;

      const pollPublic: PollPublic = {
        id: record.id,
        code: record.code,
        question: record.question,
        description: record.description,
        type: record.type,
        maxSelections: record.maxSelections,
        maxEntries: record.maxEntries,
        allowUpvotes: record.allowUpvotes,
        answersLocked: record.answersLocked,
        roundsMode: record.roundsMode,
        quizMode: record.quizMode,
        roundDurationSec: record.roundDurationSec,
        revealDelaySec: record.revealDelaySec,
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
        totalVotes: canSee ? record.totalVotes : null,
        viewer: {
          hasVoted,
          canSeeResults: canSee,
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
      if (record.deletedAt || record.isBlocked) {
        throw gone("This poll is unavailable");
      }

      const now = new Date();
      const owner = isOwnerOrAdmin(record, viewer, adminKey);
      const storedVoterId = resolveStoredVoterId(viewer);

      const activeRound = record.roundsMode
        ? await db.round.findFirst({
            where: { pollId: record.id, status: { in: ["ACTIVE", "REVEALED"] } },
            orderBy: { index: "desc" },
            select: { id: true, status: true },
          })
        : null;

      if (record.roundsMode && activeRound?.status === "ACTIVE" && !owner) {
        throw new AppError({
          code: "RESULTS_HIDDEN",
          status: 403,
          title: "Results Hidden",
          detail: "Results are hidden while the round is active",
        });
      }

      const existingVote = await db.vote.findFirst({
        where: {
          pollId: record.id,
          voterId: storedVoterId,
          ...(activeRound ? { roundId: activeRound.id } : { roundId: null }),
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
        snapshot: await buildResultsSnapshotWithIrv(record, now, storedVoterId),
        isOwner: owner,
        isPublicAlways: record.resultsVisibility === "ALWAYS",
      };
    },

    async castVote(
      idOrCode: string,
      rawInput: unknown,
      viewer: Viewer,
      requestMeta: {
        ip: string;
        userAgent: string;
        requestId: string;
        receivedAt?: Date;
        country?: string | null;
        deviceClass?: string | null;
        browserFamily?: string | null;
        referrerSource?: string | null;
      },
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
          if (poll.deletedAt || poll.isBlocked) {
            throw gone("This poll is unavailable");
          }
          if (poll.bannedVoterIds.includes(storedVoterId)) {
            throw forbidden("You are not permitted to vote in this poll");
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

          let activeRound: {
            id: string;
            index: number;
            startsAt: Date;
            endsAt: Date;
          } | null = null;

          if (poll.roundsMode) {
            const round = await tx.round.findFirst({
              where: { pollId: poll.id, status: "ACTIVE" },
              orderBy: { index: "desc" },
              select: { id: true, index: true, startsAt: true, endsAt: true },
            });
            if (!round || round.endsAt.getTime() <= graceNow.getTime()) {
              throw new AppError({
                code: "POLL_CLOSED",
                status: 409,
                title: "Round Closed",
                detail: "No active timed round is currently accepting votes",
              });
            }
            activeRound = round;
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
              roundId: activeRound ? activeRound.id : null,
              voterId: storedVoterId,
              userId: viewer.kind === "user" ? viewer.userId : null,
              ipHash: hashIpDaily(requestMeta.ip),
              userAgentHash: hashUserAgentDaily(requestMeta.userAgent),
              country: requestMeta.country ?? null,
              deviceClass: requestMeta.deviceClass ?? null,
              browserFamily: requestMeta.browserFamily ?? null,
              referrerSource: requestMeta.referrerSource ?? null,
              choices: {
                create: choices.map((c) => ({
                  optionId: c.optionId ?? null,
                  rank: c.rank ?? null,
                  text: c.text ?? null,
                  normalizedText:
                    c.normalizedText ?? (c.text ? c.text.trim().toLowerCase() : null),
                })),
              },
            },
            select: { id: true },
          });

          await incrementVoteCounts(tx, { pollId: poll.id, optionIds: optionIdsForCount });

          const roundAnsweredCount = activeRound
            ? await tx.vote.count({ where: { roundId: activeRound.id } })
            : 0;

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
            activeRound,
            roundAnsweredCount,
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

      const snapshot = await buildResultsSnapshotWithIrv(updatedPoll, now, storedVoterId);

      // Record streaming ballot-stuffing anomaly signals (fail-open)
      void recordVoteAnomalySignal({
        pollId: updatedPoll.id,
        ipHash: hashIpDaily(requestMeta.ip),
        userAgentHash: hashUserAgentDaily(requestMeta.userAgent),
      });

      // Update Redis sorted set words:{pollId} for WORDCLOUD polls (fail-open)
      if (updatedPoll.type === "WORDCLOUD") {
        try {
          const zkey = `words:${updatedPoll.id}`;
          const wordEntries = snapshot.words ?? [];
          if (wordEntries.length > 0) {
            const pipe = redis.pipeline();
            for (const w of wordEntries) {
              pipe.zadd(zkey, w.count, w.text);
            }
            pipe.expire(zkey, 3600);
            await pipe.exec();
          }
        } catch {
          // Non-fatal
        }
      }

      // Publish after commit; in active rounds mode, emit participation count instead of per-option counts (anti-copying)
      try {
        if (updatedPoll.roundsMode) {
          const round = await db.round.findFirst({
            where: { pollId: updatedPoll.id, status: "ACTIVE" },
            orderBy: { index: "desc" },
            include: { _count: { select: { votes: true } } },
          });
          if (round) {
            await realtime.publish(`results:${updatedPoll.id}`, {
              id: `${Date.now()}`,
              type: "round",
              ts: now.toISOString(),
              payload: {
                pollId: updatedPoll.id,
                roundId: round.id,
                roundIndex: round.index,
                status: "ACTIVE",
                startsAt: round.startsAt.toISOString(),
                endsAt: round.endsAt.toISOString(),
                serverNow: now.toISOString(),
                answeredCount: round._count.votes,
              },
            });
          }
        } else {
          await realtime.publish(`results:${updatedPoll.id}`, {
            id: String(updatedPoll.version),
            type: "results",
            ts: now.toISOString(),
            payload: snapshot,
          });
        }
      } catch (err) {
        console.error("Failed to publish vote update to Redis:", err);
      }

      const isOwner = updatedPoll.ownerId !== null && viewer.kind === "user" && updatedPoll.ownerId === viewer.userId;
      const baseVisibility = canSeeResults(updatedPoll, { hasVoted: true, isOwner }, now);
      const canSeeNow = baseVisibility.allowed && !updatedPoll.roundsMode;

      const viewerState: PollViewer = {
        hasVoted: true,
        canSeeResults: canSeeNow,
        votedOptionIds: chosenOptionIds,
      };

      return {
        voteId,
        results: canSeeNow ? snapshot : null,
        viewer: viewerState,
      };
    },

    async upvoteFreeTextAnswer(
      idOrCode: string,
      answerId: string,
      viewer: Viewer,
    ): Promise<{ answerId: string; upvoteCount: number; upvoted: boolean }> {
      const storedVoterId = resolveStoredVoterId(viewer);
      const now = new Date();

      const txResult = await db.$transaction(async (tx) => {
        const poll = await tx.poll.findFirst({
          where: { OR: [{ id: idOrCode }, { code: idOrCode }] },
          include: { options: { orderBy: { position: "asc" } } },
        });
        if (!poll) throw notFound("Poll not found", "POLL_NOT_FOUND");
        if (poll.deletedAt) throw gone("Poll has been deleted");
        if (poll.type !== "FREETEXT" || !poll.allowUpvotes) {
          throw forbidden("Upvoting answers is not enabled for this poll");
        }
        if (computeEffectiveStatus(poll, now) === "CLOSED") {
          throw conflict("This poll is closed", "POLL_CLOSED");
        }

        const answer = await tx.voteChoice.findFirst({
          where: {
            id: answerId,
            isHidden: false,
            vote: { pollId: poll.id },
          },
          select: { id: true, upvoteCount: true },
        });
        if (!answer) {
          throw notFound("Answer not found", "OPTION_INVALID");
        }

        const existing = await tx.answerVote.findUnique({
          where: { answerId_voterId: { answerId, voterId: storedVoterId } },
          select: { id: true },
        });
        if (existing) {
          return { poll, upvoteCount: answer.upvoteCount, changed: false };
        }

        await tx.answerVote.create({
          data: { answerId, voterId: storedVoterId },
        });
        const updatedChoice = await tx.voteChoice.update({
          where: { id: answerId },
          data: { upvoteCount: { increment: 1 } },
          select: { upvoteCount: true },
        });
        const refreshedPoll = await tx.poll.update({
          where: { id: poll.id },
          data: { version: { increment: 1 } },
          include: { options: { orderBy: { position: "asc" } } },
        });

        return { poll: refreshedPoll, upvoteCount: updatedChoice.upvoteCount, changed: true };
      });

      if (txResult.changed) {
        const snapshot = await buildResultsSnapshotWithIrv(txResult.poll, now);
        await realtime
          .publish(`results:${txResult.poll.id}`, {
            id: String(txResult.poll.version),
            type: "results",
            ts: now.toISOString(),
            payload: snapshot,
          })
          .catch(() => {});
      }

      return {
        answerId,
        upvoteCount: txResult.upvoteCount,
        upvoted: true,
      };
    },

    async moderateFreeTextAnswer(
      idOrCode: string,
      answerId: string,
      hidden: boolean,
      viewer: Viewer,
      adminKey: string | null,
    ): Promise<{ answerId: string; isHidden: boolean }> {
      const poll = await requireOwnerOrAdminKey(idOrCode, viewer, adminKey);
      const now = new Date();

      const updatedPoll = await db.$transaction(async (tx) => {
        const answer = await tx.voteChoice.findFirst({
          where: {
            id: answerId,
            vote: { pollId: poll.id },
          },
          select: { id: true },
        });
        if (!answer) {
          throw notFound("Answer not found", "OPTION_INVALID");
        }

        await tx.voteChoice.update({
          where: { id: answerId },
          data: { isHidden: hidden },
        });

        await tx.auditLog.create({
          data: {
            pollId: poll.id,
            actorId: viewer.kind === "user" ? viewer.userId : null,
            action: hidden ? "ANSWER_HIDDEN" : "ANSWER_UNHIDDEN",
            meta: { answerId } as object,
          },
        });

        return tx.poll.update({
          where: { id: poll.id },
          data: { version: { increment: 1 } },
          include: { options: { orderBy: { position: "asc" } } },
        });
      });

      await realtime
        .publish(`results:${updatedPoll.id}`, {
          id: `${Date.now()}`,
          type: "moderation",
          ts: now.toISOString(),
          payload: {
            pollId: updatedPoll.id,
            action: hidden ? "hide_answer" : "unhide_answer",
            answerId,
          },
        })
        .catch(() => {});

      const snapshot = await buildResultsSnapshotWithIrv(updatedPoll, now);
      await realtime
        .publish(`results:${updatedPoll.id}`, {
          id: String(updatedPoll.version),
          type: "results",
          ts: now.toISOString(),
          payload: snapshot,
        })
        .catch(() => {});

      return { answerId, isHidden: hidden };
    },
  };
}

export const voteService = createVoteService();
