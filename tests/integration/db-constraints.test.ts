import { Prisma } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import {
  closeExpiredPolls,
  getPollByCodeWithOptions,
  listPollsByOwner,
} from "@/modules/polls/repo";
import { insertVoteWithChoices } from "@/modules/votes/repo";

describe("Database constraints, concurrency, and repositories", () => {
  const createdPollIds: string[] = [];
  let ownerId = "";

  beforeAll(async () => {
    const user = await db.user.upsert({
      where: { email: "db-test@pollpulse.dev" },
      update: {},
      create: { email: "db-test@pollpulse.dev", name: "DB Test User" },
    });
    ownerId = user.id;
  });

  afterAll(async () => {
    if (createdPollIds.length > 0) {
      await db.poll.deleteMany({
        where: { id: { in: createdPollIds } },
      });
    }
    await db.user.deleteMany({
      where: { email: "db-test@pollpulse.dev" },
    });
  });

  it("rejects duplicate (pollId, voterId) votes with unique constraint P2002", async () => {
    const poll = await db.poll.create({
      data: {
        code: `DUP${Date.now().toString().slice(-4)}`,
        ownerId,
        question: "Duplicate vote guard test?",
        type: "SINGLE",
        options: {
          create: [
            { label: "Yes", position: 0 },
            { label: "No", position: 1 },
          ],
        },
      },
      include: { options: true },
    });
    createdPollIds.push(poll.id);

    const opt = poll.options[0];
    expect(opt).toBeDefined();

    await insertVoteWithChoices({
      pollId: poll.id,
      voterId: "same-voter-1",
      choices: [{ optionId: opt?.id }],
    });

    await expect(
      insertVoteWithChoices({
        pollId: poll.id,
        voterId: "same-voter-1",
        choices: [{ optionId: opt?.id }],
      }),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002",
    );
  });

  it("keeps Option.voteCount and Poll.totalVotes equal to COUNT(*) after 200 concurrent vote inserts", async () => {
    const poll = await db.poll.create({
      data: {
        code: `CON${Date.now().toString().slice(-4)}`,
        ownerId,
        question: "200 concurrent votes test?",
        type: "SINGLE",
        options: {
          create: [
            { label: "Option A", position: 0 },
            { label: "Option B", position: 1 },
          ],
        },
      },
      include: { options: { orderBy: { position: "asc" } } },
    });
    createdPollIds.push(poll.id);

    const optA = poll.options[0];
    const optB = poll.options[1];
    expect(optA).toBeDefined();
    expect(optB).toBeDefined();

    const tasks = Array.from({ length: 200 }, (_, i) => {
      const targetOption = i % 2 === 0 ? optA : optB;
      return insertVoteWithChoices({
        pollId: poll.id,
        voterId: `concurrent-voter-${i}`,
        choices: [{ optionId: targetOption?.id }],
      });
    });

    await Promise.all(tasks);

    const refreshed = await getPollByCodeWithOptions(poll.code);
    expect(refreshed).not.toBeNull();
    expect(refreshed?.totalVotes).toBe(200);

    const actualVotes = await db.vote.count({ where: { pollId: poll.id } });
    expect(actualVotes).toBe(200);

    for (const option of refreshed?.options ?? []) {
      const actualChoices = await db.voteChoice.count({
        where: { optionId: option.id },
      });
      expect(option.voteCount).toBe(actualChoices);
      expect(option.voteCount).toBe(100);
    }
  }, 30_000);

  it("supports listPollsByOwner cursor pagination and closeExpiredPolls", async () => {
    const pastCreated = new Date(Date.now() - 120_000);
    const pastCloses = new Date(Date.now() - 60_000);

    const expiredPoll = await db.poll.create({
      data: {
        code: `EXP${Date.now().toString().slice(-4)}`,
        ownerId,
        question: "Expired poll sweeper test?",
        status: "OPEN",
        createdAt: pastCreated,
        closesAt: pastCloses,
        options: {
          create: [
            { label: "A", position: 0 },
            { label: "B", position: 1 },
          ],
        },
      },
    });
    createdPollIds.push(expiredPoll.id);

    const listed = await listPollsByOwner({ ownerId, limit: 10 });
    expect(listed.items.some((p) => p.id === expiredPoll.id)).toBe(true);

    const closed = await closeExpiredPolls(new Date());
    expect(closed.count).toBeGreaterThanOrEqual(1);

    const afterClose = await getPollByCodeWithOptions(expiredPoll.code);
    expect(afterClose?.status).toBe("CLOSED");
  });
});
