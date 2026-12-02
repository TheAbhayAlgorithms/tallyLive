import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { redisStore } from "@/lib/redis";
import { voteService } from "@/modules/votes/service";

describe("Feature 8 — Multiple-choice & Ranked-choice integration", () => {
  const createdPollIds: string[] = [];

  afterAll(async () => {
    if (createdPollIds.length > 0) {
      await db.poll.deleteMany({ where: { id: { in: createdPollIds } } });
    }
  });

  it("handles MULTIPLE choice voting, enforces maxSelections, and allows percentages > 100%", async () => {
    const poll = await db.poll.create({
      data: {
        code: `M8${Date.now().toString().slice(-5)}`,
        question: "Pick up to 2 pizza toppings?",
        type: "MULTIPLE",
        maxSelections: 2,
        status: "OPEN",
        options: {
          create: [
            { label: "Pepperoni", position: 0 },
            { label: "Mushrooms", position: 1 },
            { label: "Olives", position: 2 },
          ],
        },
      },
      include: { options: { orderBy: { position: "asc" } } },
    });
    createdPollIds.push(poll.id);

    const [optA, optB, optC] = poll.options;
    expect(optA && optB && optC).toBeDefined();

    // Rejects > maxSelections with TOO_MANY_SELECTIONS
    await expect(
      voteService.castVote(
        poll.code,
        { kind: "multiple", optionIds: [optA!.id, optB!.id, optC!.id] },
        { kind: "anonymous", voterId: "mult-v1" },
        { ip: "127.0.0.1", userAgent: "vitest", requestId: "r1" },
      ),
    ).rejects.toMatchObject({ status: 422, code: "TOO_MANY_SELECTIONS" });

    // Voter 1 picks A + B; Voter 2 picks A + C -> totalVotes = 2, A=2 (100%), B=1 (50%), C=1 (50%) -> sum = 200%!
    await voteService.castVote(
      poll.code,
      { kind: "multiple", optionIds: [optA!.id, optB!.id] },
      { kind: "anonymous", voterId: "mult-v1" },
      { ip: "127.0.0.1", userAgent: "vitest", requestId: "r2" },
    );
    const receipt2 = await voteService.castVote(
      poll.code,
      { kind: "multiple", optionIds: [optA!.id, optC!.id] },
      { kind: "anonymous", voterId: "mult-v2" },
      { ip: "127.0.0.1", userAgent: "vitest", requestId: "r3" },
    );

    expect(receipt2.results?.totalVotes).toBe(2);
    expect(receipt2.results?.pollType).toBe("MULTIPLE");
    const pctMap = new Map(receipt2.results?.options.map((o) => [o.id, o.percent]));
    expect(pctMap.get(optA!.id)).toBe(100);
    expect(pctMap.get(optB!.id)).toBe(50);
    expect(pctMap.get(optC!.id)).toBe(50);
  });

  it("computes IRV rounds on RANKED votes, rejects duplicates/invalid IDs, and caches in Redis by version", async () => {
    const poll = await db.poll.create({
      data: {
        code: `R8${Date.now().toString().slice(-5)}`,
        question: "Rank your preferred offsite cities?",
        type: "RANKED",
        status: "OPEN",
        options: {
          create: [
            { label: "Tokyo", position: 0 },
            { label: "Lisbon", position: 1 },
            { label: "Denver", position: 2 },
          ],
        },
      },
      include: { options: { orderBy: { position: "asc" } } },
    });
    createdPollIds.push(poll.id);

    const [tokyo, lisbon, denver] = poll.options;
    expect(tokyo && lisbon && denver).toBeDefined();

    // Reject duplicate option IDs in ranking
    await expect(
      voteService.castVote(
        poll.code,
        { kind: "ranked", ranking: [tokyo!.id, tokyo!.id] },
        { kind: "anonymous", voterId: "rank-v1" },
        { ip: "127.0.0.1", userAgent: "vitest", requestId: "rr0" },
      ),
    ).rejects.toThrowError(/Duplicate options in ranking/);

    // Reject foreign option ID with OPTION_INVALID
    await expect(
      voteService.castVote(
        poll.code,
        { kind: "ranked", ranking: ["cm3x9a1b20000abc123def999"] },
        { kind: "anonymous", voterId: "rank-v1" },
        { ip: "127.0.0.1", userAgent: "vitest", requestId: "rr1" },
      ),
    ).rejects.toMatchObject({ status: 422, code: "OPTION_INVALID" });

    // Cast 5 ballots:
    // 2: Tokyo > Denver > Lisbon
    // 2: Lisbon > Denver > Tokyo
    // 1: Denver > Lisbon > Tokyo -> Round 1: Tokyo=2, Lisbon=2, Denver=1 -> Denver eliminated -> Lisbon gets 3 (60%)!
    const cast = (voterId: string, ranking: string[]) =>
      voteService.castVote(
        poll.code,
        { kind: "ranked", ranking },
        { kind: "anonymous", voterId },
        { ip: "127.0.0.1", userAgent: "vitest", requestId: `req-${voterId}` },
      );

    await cast("r-v1", [tokyo!.id, denver!.id, lisbon!.id]);
    await cast("r-v2", [tokyo!.id, denver!.id, lisbon!.id]);
    await cast("r-v3", [lisbon!.id, denver!.id, tokyo!.id]);
    await cast("r-v4", [lisbon!.id, denver!.id, tokyo!.id]);
    const lastReceipt = await cast("r-v5", [denver!.id, lisbon!.id]);

    expect(lastReceipt.results?.totalVotes).toBe(5);
    expect(lastReceipt.results?.winnerOptionId).toBe(lisbon!.id);
    expect(lastReceipt.results?.rankedRounds).toHaveLength(2);
    expect(lastReceipt.results?.rankedRounds?.[0]?.eliminatedOptionId).toBe(denver!.id);
    expect(lastReceipt.results?.rankedRounds?.[1]?.counts[lisbon!.id]).toBe(3);

    // Check cached in Redis at irv:{pollId}:{version}
    const cachedRaw = await redisStore.get(`irv:${poll.id}:${lastReceipt.results?.version}`);
    expect(cachedRaw).toBeTruthy();

    // Reading results again hits the cached IRV rounds identically
    const fetched = await voteService.getPollResults(
      poll.code,
      { kind: "anonymous", voterId: "r-viewer" },
      null,
    );
    expect(fetched.snapshot.winnerOptionId).toBe(lisbon!.id);
    expect(fetched.snapshot.rankedRounds).toHaveLength(2);
  });
});
