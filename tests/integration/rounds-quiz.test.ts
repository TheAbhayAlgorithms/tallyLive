import { NextRequest } from "next/server";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { GET as getLeaderboard } from "@/app/api/v1/polls/[id]/leaderboard/route";
import { GET as getResults } from "@/app/api/v1/polls/[id]/results/route";
import { GET as getPoll } from "@/app/api/v1/polls/[id]/route";
import { POST as startRound } from "@/app/api/v1/polls/[id]/rounds/route";
import { POST as castVote } from "@/app/api/v1/polls/[id]/votes/route";
import { POST as endRound } from "@/app/api/v1/rounds/[roundId]/end/route";
import { hashAdminKey } from "@/modules/auth/guards";

describe("Feature 15 — Timed rounds & quiz mode integration", () => {
  const createdPollIds: string[] = [];

  afterAll(async () => {
    if (createdPollIds.length > 0) {
      await db.poll.deleteMany({ where: { id: { in: createdPollIds } } });
    }
  });

  it("enforces anti-copying during ACTIVE round, reveals isCorrect + scores after REVEALED, and allows multi-round voting", async () => {
    const rawAdminKey = `quiz-admin-${Date.now()}`;
    const poll = await db.poll.create({
      data: {
        code: `QZ${Date.now().toString().slice(-5)}`,
        adminKeyHash: hashAdminKey(rawAdminKey),
        question: "Capital of France?",
        type: "SINGLE",
        roundsMode: true,
        quizMode: true,
        roundDurationSec: 30,
        options: {
          create: [
            { label: "Paris", position: 0, isCorrect: true },
            { label: "Lyon", position: 1, isCorrect: false },
          ],
        },
      },
      include: { options: { orderBy: { position: "asc" } } },
    });
    createdPollIds.push(poll.id);

    const correctOpt = poll.options[0];
    if (!correctOpt) throw new Error("Missing option");

    // 1. Start Round 0
    const startBody = JSON.stringify({ durationSec: 30, revealDelaySec: 2, points: 1000 });
    const startRes = await startRound(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}/rounds`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(startBody)),
          "X-Admin-Key": rawAdminKey,
        },
        body: startBody,
      }),
      { params: Promise.resolve({ id: poll.id }) },
    );
    expect(startRes.status).toBe(201);
    const startJson = (await startRes.json()) as {
      data: { id: string; index: number; status: string };
    };
    expect(startJson.data.status).toBe("ACTIVE");
    const round0Id = startJson.data.id;

    // 2. Public GET /polls/[id] never leaks isCorrect, and GET /results returns 403 while ACTIVE
    const pollRes = await getPoll(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}`),
      { params: Promise.resolve({ id: poll.id }) },
    );
    const pollJson = (await pollRes.json()) as { data: Record<string, unknown> };
    expect(JSON.stringify(pollJson.data)).not.toContain("isCorrect");

    const hiddenRes = await getResults(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}/results`),
      { params: Promise.resolve({ id: poll.id }) },
    );
    expect(hiddenRes.status).toBe(403);

    // 3. Voter casts vote in Round 0 -> anti-copying returns results: null
    const voteBody = JSON.stringify({ kind: "single", optionId: correctOpt.id });
    const voteRes = await castVote(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}/votes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(voteBody)),
          "Idempotency-Key": `qz-r0-${Date.now()}-abcdef`,
        },
        body: voteBody,
      }),
      { params: Promise.resolve({ id: poll.id }) },
    );
    expect(voteRes.status).toBe(201);
    const voteCookie = voteRes.headers.get("set-cookie")?.split(";")[0] ?? "";
    const voteJson = (await voteRes.json()) as { data: { results: unknown } };
    expect(voteJson.data.results).toBeNull();

    // Duplicate vote in SAME round -> 409 ALREADY_VOTED
    const dupRes = await castVote(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}/votes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(voteBody)),
          "Idempotency-Key": `qz-r0-dup-${Date.now()}-abcdef`,
          cookie: voteCookie,
        },
        body: voteBody,
      }),
      { params: Promise.resolve({ id: poll.id }) },
    );
    expect(dupRes.status).toBe(409);

    // 4. End Round 0 early -> REVEALED + quiz score computed + correctOptionIds revealed
    const endRes = await endRound(
      new NextRequest(`http://localhost:3000/api/v1/rounds/${round0Id}/end`, {
        method: "POST",
        headers: { "X-Admin-Key": rawAdminKey },
      }),
      { params: Promise.resolve({ roundId: round0Id }) },
    );
    expect(endRes.status).toBe(200);

    const revealedResults = await getResults(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}/results`, {
        headers: { cookie: voteCookie },
      }),
      { params: Promise.resolve({ id: poll.id }) },
    );
    expect(revealedResults.status).toBe(200);
    const revJson = (await revealedResults.json()) as {
      data: { correctOptionIds?: string[] };
    };
    expect(revJson.data.correctOptionIds).toEqual([correctOpt.id]);

    const lbRes = await getLeaderboard(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}/leaderboard`, {
        headers: { cookie: voteCookie },
      }),
      { params: Promise.resolve({ id: poll.id }) },
    );
    expect(lbRes.status).toBe(200);
    const lbJson = (await lbRes.json()) as {
      data: { entries: Array<{ rank: number; points: number; correctCount: number }> };
    };
    expect(lbJson.data.entries).toHaveLength(1);
    expect(lbJson.data.entries[0]?.rank).toBe(1);
    expect(lbJson.data.entries[0]?.points).toBeGreaterThanOrEqual(500);

    // 5. Start Round 1 -> same voter CAN vote again in new round
    const startR1 = await startRound(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}/rounds`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(startBody)),
          "X-Admin-Key": rawAdminKey,
        },
        body: startBody,
      }),
      { params: Promise.resolve({ id: poll.id }) },
    );
    expect(startR1.status).toBe(201);

    const voteR1 = await castVote(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}/votes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(voteBody)),
          "Idempotency-Key": `qz-r1-${Date.now()}-abcdef`,
          cookie: voteCookie,
        },
        body: voteBody,
      }),
      { params: Promise.resolve({ id: poll.id }) },
    );
    expect(voteR1.status).toBe(201);
  });
});
