import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const shouldFix = process.argv.includes("--fix");

  const polls = await prisma.poll.findMany({
    where: { deletedAt: null },
    select: {
      id: true,
      code: true,
      type: true,
      totalVotes: true,
      options: {
        select: {
          id: true,
          label: true,
          voteCount: true,
        },
      },
    },
  });

  let driftCount = 0;

  for (const poll of polls) {
    const actualPollVotes = await prisma.vote.count({
      where: { pollId: poll.id },
    });

    if (poll.totalVotes !== actualPollVotes) {
      driftCount++;
      console.log(
        `[DRIFT] Poll ${poll.code} (${poll.id}): stored totalVotes=${poll.totalVotes}, actual=${actualPollVotes}`,
      );
      if (shouldFix) {
        await prisma.poll.update({
          where: { id: poll.id },
          data: { totalVotes: actualPollVotes },
        });
      }
    }

    for (const option of poll.options) {
      const actualOptionCount = await prisma.voteChoice.count({
        where: {
          optionId: option.id,
          ...(poll.type === "RANKED" ? { rank: 1 } : {}),
        },
      });

      if (option.voteCount !== actualOptionCount) {
        driftCount++;
        console.log(
          `[DRIFT] Option ${option.id} ("${option.label}") on ${poll.code}: stored voteCount=${option.voteCount}, actual=${actualOptionCount}`,
        );
        if (shouldFix) {
          await prisma.option.update({
            where: { id: option.id },
            data: { voteCount: actualOptionCount },
          });
        }
      }
    }
  }

  if (driftCount === 0) {
    console.log(`Reconciliation complete: 0 drifts across ${polls.length} polls.`);
  } else {
    console.log(
      `Reconciliation complete: ${driftCount} drift(s) detected.${shouldFix ? " All fixed." : " Re-run with --fix to repair."}`,
    );
  }
}

main()
  .catch((err) => {
    console.error("Reconcile failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
