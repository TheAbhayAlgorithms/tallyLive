import { db } from "@/lib/db";

export async function listRoundsByPoll(pollId: string) {
  return db.round.findMany({
    where: { pollId },
    orderBy: { index: "asc" },
    include: {
      _count: {
        select: { votes: true },
      },
    },
  });
}

export async function findActiveRoundForPoll(pollId: string) {
  return db.round.findFirst({
    where: {
      pollId,
      status: { in: ["ACTIVE", "REVEALED"] },
    },
    orderBy: { index: "desc" },
    include: {
      _count: {
        select: { votes: true },
      },
    },
  });
}

export async function findRoundByIdWithPoll(roundId: string) {
  return db.round.findUnique({
    where: { id: roundId },
    include: {
      poll: {
        include: {
          options: { orderBy: { position: "asc" } },
        },
      },
    },
  });
}

export async function findDueActiveRounds(now: Date) {
  return db.round.findMany({
    where: {
      status: "ACTIVE",
      endsAt: { lte: now },
    },
    include: {
      poll: {
        include: {
          options: { orderBy: { position: "asc" } },
        },
      },
    },
  });
}

export async function listScoresForPoll(pollId: string) {
  return db.score.findMany({
    where: { pollId },
    orderBy: [{ points: "desc" }, { correctCount: "desc" }, { updatedAt: "asc" }],
  });
}
