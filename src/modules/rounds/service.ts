import { db } from "@/lib/db";
import { notFound } from "@/lib/errors";
import type { Viewer } from "@/lib/http";
import { getRealtimeAdapter } from "@/lib/realtime";
import { redis } from "@/lib/redis";
import { requireOwnerOrAdminKey } from "@/modules/auth/guards";
import { buildResultsSnapshotWithIrv, resolveStoredVoterId } from "@/modules/votes/service";
import {
  findDueActiveRounds,
  findRoundByIdWithPoll,
  listRoundsByPoll,
  listScoresForPoll,
} from "./repo";
import {
  StartRoundInputSchema,
  type LeaderboardEntry,
  type RoundItem,
} from "./schema";
import { computeQuizPoints, rankLeaderboard } from "./scoring";

const globalForTimers = globalThis as unknown as {
  roundTimers: Map<string, ReturnType<typeof setTimeout>> | undefined;
};

function getTimerMap(): Map<string, ReturnType<typeof setTimeout>> {
  if (!globalForTimers.roundTimers) {
    globalForTimers.roundTimers = new Map();
  }
  return globalForTimers.roundTimers;
}

function scheduleRoundRevealTimer(roundId: string, endsAt: Date) {
  const delayMs = endsAt.getTime() - Date.now();
  if (delayMs <= 0 || delayMs > 310_000) return;

  const timers = getTimerMap();
  const existing = timers.get(roundId);
  if (existing) clearTimeout(existing);

  const timer = setTimeout(() => {
    timers.delete(roundId);
    void revealRoundById(roundId, new Date()).catch(() => {});
  }, delayMs + 50);

  if (typeof timer === "object" && "unref" in timer && typeof timer.unref === "function") {
    timer.unref();
  }
  timers.set(roundId, timer);
}

/**
 * Transitions an ACTIVE round to REVEALED (idempotent via conditional updateMany),
 * awards quiz points if quizMode is enabled, and broadcasts `round` + `results` SSE events.
 */
export async function revealRoundById(
  roundId: string,
  now: Date = new Date(),
): Promise<RoundItem | null> {
  const roundRecord = await findRoundByIdWithPoll(roundId);
  if (!roundRecord || roundRecord.status !== "ACTIVE") {
    return null;
  }

  const result = await db.$transaction(async (tx) => {
    const updated = await tx.round.updateMany({
      where: { id: roundId, status: "ACTIVE" },
      data: { status: "REVEALED" },
    });
    if (updated.count === 0) {
      return null;
    }

    if (roundRecord.poll.quizMode) {
      const correctIds = new Set(
        roundRecord.poll.options.filter((o) => o.isCorrect).map((o) => o.id),
      );
      const votes = await tx.vote.findMany({
        where: { roundId },
        include: {
          choices: { select: { optionId: true } },
          user: { select: { name: true } },
        },
      });

      for (const vote of votes) {
        const pickedIds = vote.choices
          .map((c) => c.optionId)
          .filter((id): id is string => typeof id === "string");
        const isCorrect =
          correctIds.size > 0 &&
          pickedIds.length > 0 &&
          pickedIds.some((id) => correctIds.has(id));

        const existingScore = await tx.score.findUnique({
          where: {
            pollId_voterId: {
              pollId: roundRecord.pollId,
              voterId: vote.voterId,
            },
          },
        });

        const { pointsEarned, newStreak } = computeQuizPoints({
          basePoints: roundRecord.points,
          startsAt: roundRecord.startsAt,
          endsAt: roundRecord.endsAt,
          answeredAt: vote.createdAt,
          isCorrect,
          previousStreak: existingScore?.streak ?? 0,
        });

        const displayName =
          vote.user?.name?.trim().slice(0, 40) ||
          `Player ${vote.voterId.slice(0, 4).toUpperCase()}`;

        await tx.score.upsert({
          where: {
            pollId_voterId: {
              pollId: roundRecord.pollId,
              voterId: vote.voterId,
            },
          },
          create: {
            pollId: roundRecord.pollId,
            voterId: vote.voterId,
            displayName,
            points: pointsEarned,
            correctCount: isCorrect ? 1 : 0,
            streak: newStreak,
          },
          update: {
            points: { increment: pointsEarned },
            correctCount: { increment: isCorrect ? 1 : 0 },
            streak: newStreak,
            ...(vote.user?.name ? { displayName } : {}),
          },
        });
      }
    }

    const refreshedPoll = await tx.poll.update({
      where: { id: roundRecord.pollId },
      data: { version: { increment: 1 } },
      include: { options: { orderBy: { position: "asc" } } },
    });

    const refreshedRound = await tx.round.findUnique({
      where: { id: roundId },
      include: { _count: { select: { votes: true } } },
    });

    return { refreshedPoll, refreshedRound };
  });

  if (!result || !result.refreshedRound) {
    return null;
  }

  try {
    await redis.zrem("rounds:due", roundId);
  } catch {
    // Non-fatal
  }

  const adapter = getRealtimeAdapter();
  await adapter
    .publish(`results:${roundRecord.pollId}`, {
      id: `${Date.now()}`,
      type: "round",
      ts: now.toISOString(),
      payload: {
        pollId: roundRecord.pollId,
        roundId: result.refreshedRound.id,
        roundIndex: result.refreshedRound.index,
        status: "REVEALED",
        startsAt: result.refreshedRound.startsAt.toISOString(),
        endsAt: result.refreshedRound.endsAt.toISOString(),
        serverNow: now.toISOString(),
        answeredCount: result.refreshedRound._count.votes,
      },
    })
    .catch(() => {});

  const snapshot = await buildResultsSnapshotWithIrv(result.refreshedPoll, now);
  await adapter
    .publish(`results:${roundRecord.pollId}`, {
      id: String(result.refreshedPoll.version),
      type: "results",
      ts: now.toISOString(),
      payload: snapshot,
    })
    .catch(() => {});

  return {
    id: result.refreshedRound.id,
    pollId: result.refreshedRound.pollId,
    index: result.refreshedRound.index,
    startsAt: result.refreshedRound.startsAt.toISOString(),
    endsAt: result.refreshedRound.endsAt.toISOString(),
    revealAt: result.refreshedRound.revealAt
      ? result.refreshedRound.revealAt.toISOString()
      : null,
    points: result.refreshedRound.points,
    status: result.refreshedRound.status,
    answeredCount: result.refreshedRound._count.votes,
    serverNow: now.toISOString(),
  };
}

/**
 * Transitions all due ACTIVE rounds whose endsAt <= now (used by sweeper & lazy reads).
 */
export async function processDueRoundTransitions(
  now: Date = new Date(),
): Promise<number> {
  const due = await findDueActiveRounds(now);
  let transitioned = 0;
  for (const r of due) {
    const out = await revealRoundById(r.id, now);
    if (out) transitioned += 1;
  }
  return transitioned;
}

export async function startPollRound(
  idOrCode: string,
  rawInput: unknown,
  viewer: Viewer,
  adminKey: string | null,
): Promise<RoundItem> {
  const poll = await requireOwnerOrAdminKey(idOrCode, viewer, adminKey);
  const input = StartRoundInputSchema.parse(rawInput);
  const now = new Date();

  const durationSec = input.durationSec ?? poll.roundDurationSec ?? 30;
  const revealDelaySec = input.revealDelaySec ?? poll.revealDelaySec ?? 3;
  const startsAt = now;
  const endsAt = new Date(now.getTime() + durationSec * 1000);
  const revealAt = new Date(endsAt.getTime() + revealDelaySec * 1000);

  const created = await db.$transaction(async (tx) => {
    await tx.round.updateMany({
      where: { pollId: poll.id, status: { in: ["ACTIVE", "REVEALED"] } },
      data: { status: "CLOSED" },
    });

    const latest = await tx.round.findFirst({
      where: { pollId: poll.id },
      orderBy: { index: "desc" },
      select: { index: true },
    });

    const nextIndex = (latest?.index ?? -1) + 1;
    const round = await tx.round.create({
      data: {
        pollId: poll.id,
        index: nextIndex,
        startsAt,
        endsAt,
        revealAt,
        points: input.points,
        status: "ACTIVE",
      },
    });

    await tx.poll.update({
      where: { id: poll.id },
      data: {
        roundsMode: true,
        status: "OPEN",
        version: { increment: 1 },
      },
    });

    return round;
  });

  try {
    await redis.zadd("rounds:due", endsAt.getTime(), created.id);
  } catch {
    // Non-fatal; Postgres + timer fallback handle transition
  }
  scheduleRoundRevealTimer(created.id, endsAt);

  await getRealtimeAdapter()
    .publish(`results:${poll.id}`, {
      id: `${Date.now()}`,
      type: "round",
      ts: now.toISOString(),
      payload: {
        pollId: poll.id,
        roundId: created.id,
        roundIndex: created.index,
        status: "ACTIVE",
        startsAt: created.startsAt.toISOString(),
        endsAt: created.endsAt.toISOString(),
        serverNow: now.toISOString(),
        answeredCount: 0,
      },
    })
    .catch(() => {});

  return {
    id: created.id,
    pollId: created.pollId,
    index: created.index,
    startsAt: created.startsAt.toISOString(),
    endsAt: created.endsAt.toISOString(),
    revealAt: created.revealAt ? created.revealAt.toISOString() : null,
    points: created.points,
    status: created.status,
    answeredCount: 0,
    serverNow: now.toISOString(),
  };
}

export async function listPollRounds(idOrCode: string): Promise<RoundItem[]> {
  const poll = await db.poll.findFirst({
    where: { OR: [{ id: idOrCode }, { code: idOrCode }], deletedAt: null },
    select: { id: true },
  });
  if (!poll) {
    throw notFound("Poll not found", "POLL_NOT_FOUND");
  }

  const now = new Date();
  await processDueRoundTransitions(now);
  const rows = await listRoundsByPoll(poll.id);

  return rows.map((r) => ({
    id: r.id,
    pollId: r.pollId,
    index: r.index,
    startsAt: r.startsAt.toISOString(),
    endsAt: r.endsAt.toISOString(),
    revealAt: r.revealAt ? r.revealAt.toISOString() : null,
    points: r.points,
    status: r.status,
    answeredCount: r._count.votes,
    serverNow: now.toISOString(),
  }));
}

export async function endRoundEarly(
  roundId: string,
  viewer: Viewer,
  adminKey: string | null,
): Promise<RoundItem> {
  const round = await findRoundByIdWithPoll(roundId);
  if (!round) {
    throw notFound("Round not found", "POLL_NOT_FOUND");
  }
  await requireOwnerOrAdminKey(round.pollId, viewer, adminKey);

  const timers = getTimerMap();
  const timer = timers.get(roundId);
  if (timer) {
    clearTimeout(timer);
    timers.delete(roundId);
  }

  const now = new Date();
  const revealed = await revealRoundById(roundId, now);
  if (revealed) {
    return revealed;
  }

  return {
    id: round.id,
    pollId: round.pollId,
    index: round.index,
    startsAt: round.startsAt.toISOString(),
    endsAt: round.endsAt.toISOString(),
    revealAt: round.revealAt ? round.revealAt.toISOString() : null,
    points: round.points,
    status: round.status,
    serverNow: now.toISOString(),
  };
}

export async function getPollLeaderboard(
  idOrCode: string,
  viewer: Viewer,
): Promise<{ entries: LeaderboardEntry[]; viewerEntry: LeaderboardEntry | null }> {
  const poll = await db.poll.findFirst({
    where: { OR: [{ id: idOrCode }, { code: idOrCode }], deletedAt: null },
    select: { id: true },
  });
  if (!poll) {
    throw notFound("Poll not found", "POLL_NOT_FOUND");
  }

  const storedVoterId = resolveStoredVoterId(viewer);
  const raw = await listScoresForPoll(poll.id);
  const ranked = rankLeaderboard(raw);

  const entries: LeaderboardEntry[] = ranked.slice(0, 20).map((row) => ({
    rank: row.rank,
    voterId: row.voterId,
    displayName: row.displayName,
    points: row.points,
    correctCount: row.correctCount,
    streak: row.streak,
    isViewer: row.voterId === storedVoterId,
  }));

  const viewerRow = ranked.find((r) => r.voterId === storedVoterId);
  const viewerEntry: LeaderboardEntry | null = viewerRow
    ? {
        rank: viewerRow.rank,
        voterId: viewerRow.voterId,
        displayName: viewerRow.displayName,
        points: viewerRow.points,
        correctCount: viewerRow.correctCount,
        streak: viewerRow.streak,
        isViewer: true,
      }
    : null;

  return { entries, viewerEntry };
}
