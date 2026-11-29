import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ConflictError, ValidationError } from "@/lib/errors";
import type { PollRecord } from "@/modules/polls/repo";

export interface VoteRepo {
  recordVotes(params: {
    pollId: string;
    allowMultiple: boolean;
    optionIds: string[];
    voterHash: string;
    idempotencyKey: string | null;
  }): Promise<PollRecord>;
}

export const voteRepo: VoteRepo = {
  async recordVotes({ pollId, allowMultiple, optionIds, voterHash, idempotencyKey }) {
    try {
      return await db.$transaction(async (tx) => {
        const validOptions = await tx.pollOption.findMany({
          where: {
            pollId,
            id: { in: optionIds },
          },
          select: { id: true },
        });

        if (validOptions.length !== optionIds.length) {
          throw new ValidationError("One or more selected options do not belong to this poll");
        }

        for (const optionId of optionIds) {
          const dedupeKey = allowMultiple
            ? `${pollId}:${voterHash}:${optionId}`
            : `${pollId}:${voterHash}`;

          await tx.vote.create({
            data: {
              pollId,
              optionId,
              voterHash,
              dedupeKey,
              idempotencyKey: idempotencyKey
                ? allowMultiple
                  ? `${idempotencyKey}:${optionId}`
                  : idempotencyKey
                : null,
            },
          });

          await tx.pollOption.update({
            where: { id: optionId },
            data: { voteCount: { increment: 1 } },
          });
        }

        return tx.poll.update({
          where: { id: pollId },
          data: { updatedAt: new Date() },
          include: {
            options: {
              orderBy: { position: "asc" },
              select: {
                id: true,
                label: true,
                position: true,
                voteCount: true,
              },
            },
          },
        });
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        throw new ConflictError("You have already voted in this poll", "ALREADY_VOTED");
      }
      throw err;
    }
  },
};
