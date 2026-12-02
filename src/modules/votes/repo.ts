import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

export interface VoteChoiceInput {
  optionId?: string | null;
  rank?: number | null;
  text?: string | null;
  normalizedText?: string | null;
}

export interface CastVoteRecordInput {
  pollId: string;
  voterId: string;
  userId?: string | null;
  ipHash?: string | null;
  userAgentHash?: string | null;
  country?: string | null;
  choices: VoteChoiceInput[];
}

export interface CastVoteRecordResult {
  voteId: string;
  pollId: string;
  createdAt: Date;
}

export async function incrementVoteCounts(
  tx: Prisma.TransactionClient,
  params: { pollId: string; optionIds: string[] },
): Promise<void> {
  const sortedOptionIds = [...params.optionIds].sort();
  for (const optionId of sortedOptionIds) {
    await tx.$executeRaw`
      UPDATE "Option"
      SET "voteCount" = "voteCount" + 1
      WHERE "id" = ${optionId} AND "pollId" = ${params.pollId}
    `;
  }

  await tx.$executeRaw`
    UPDATE "Poll"
    SET "totalVotes" = "totalVotes" + 1,
        "version" = "version" + 1,
        "updatedAt" = NOW()
    WHERE "id" = ${params.pollId}
  `;
}

export async function insertVoteWithChoices(
  input: CastVoteRecordInput,
): Promise<CastVoteRecordResult> {
  return db.$transaction(async (tx) => {
    const vote = await tx.vote.create({
      data: {
        pollId: input.pollId,
        voterId: input.voterId,
        userId: input.userId ?? null,
        ipHash: input.ipHash ?? null,
        userAgentHash: input.userAgentHash ?? null,
        country: input.country ?? null,
        choices: {
          create: input.choices.map((c) => ({
            optionId: c.optionId ?? null,
            rank: c.rank ?? null,
            text: c.text ?? null,
            normalizedText:
              c.normalizedText ?? (c.text ? c.text.trim().toLowerCase() : null),
          })),
        },
      },
      select: {
        id: true,
        pollId: true,
        createdAt: true,
      },
    });

    const optionIds = input.choices
      .map((c) => c.optionId)
      .filter((id): id is string => typeof id === "string" && id.length > 0);

    await incrementVoteCounts(tx, {
      pollId: input.pollId,
      optionIds,
    });

    return {
      voteId: vote.id,
      pollId: vote.pollId,
      createdAt: vote.createdAt,
    };
  });
}

export async function getRankedBallotsForPoll(pollId: string): Promise<string[][]> {
  const votes = await db.vote.findMany({
    where: { pollId },
    select: {
      choices: {
        where: {
          optionId: { not: null },
          rank: { not: null },
        },
        orderBy: { rank: "asc" },
        select: { optionId: true },
      },
    },
  });

  return votes
    .map((v) =>
      v.choices
        .map((c) => c.optionId)
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    )
    .filter((ballot) => ballot.length > 0);
}

export async function getVisibleWordChoicesForPoll(pollId: string) {
  return db.voteChoice.findMany({
    where: {
      vote: { pollId },
      isHidden: false,
      text: { not: null },
    },
    orderBy: { id: "asc" },
    select: {
      text: true,
      normalizedText: true,
    },
  });
}

export async function getVisibleFreeTextAnswersForPoll(
  pollId: string,
  viewerVoterId?: string,
) {
  const rows = await db.voteChoice.findMany({
    where: {
      vote: { pollId },
      isHidden: false,
      text: { not: null },
    },
    orderBy: [{ upvoteCount: "desc" }, { id: "desc" }],
    take: 100,
    select: {
      id: true,
      text: true,
      upvoteCount: true,
      vote: { select: { createdAt: true } },
      ...(viewerVoterId
        ? {
            answerVotes: {
              where: { voterId: viewerVoterId },
              select: { id: true },
            },
          }
        : {}),
    },
  });

  return rows.map((r) => ({
    id: r.id,
    text: r.text ?? "",
    upvoteCount: r.upvoteCount,
    createdAt: r.vote.createdAt.toISOString(),
    ...(viewerVoterId
      ? {
          viewerUpvoted:
            "answerVotes" in r && Array.isArray(r.answerVotes) && r.answerVotes.length > 0,
        }
      : {}),
  }));
}
