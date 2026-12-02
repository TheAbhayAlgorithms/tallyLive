import { NextRequest } from "next/server";
import { afterAll, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { getRealtimeAdapter } from "@/lib/realtime";
import { redis } from "@/lib/redis";
import { PATCH as moderateAnswer } from "@/app/api/v1/polls/[id]/answers/[answerId]/route";
import { POST as upvoteAnswer } from "@/app/api/v1/polls/[id]/answers/[answerId]/upvote/route";
import { GET as getResults } from "@/app/api/v1/polls/[id]/results/route";
import { POST as castVote } from "@/app/api/v1/polls/[id]/votes/route";
import { hashAdminKey } from "@/modules/auth/guards";

describe("Feature 14 — WORDCLOUD & FREETEXT API integration", () => {
  const createdPollIds: string[] = [];

  afterAll(async () => {
    if (createdPollIds.length > 0) {
      for (const pid of createdPollIds) {
        await redis.del(`words:${pid}`).catch(() => {});
      }
      await db.poll.deleteMany({ where: { id: { in: createdPollIds } } });
    }
  });

  it("aggregates WORDCLOUD entries, populates Redis ZSET, and rejects profanity without echoing", async () => {
    const poll = await db.poll.create({
      data: {
        code: `WC${Date.now().toString().slice(-5)}`,
        question: "One word to describe our sprint?",
        type: "WORDCLOUD",
        maxEntries: 3,
        blockedTerms: ["forbidden"],
      },
    });
    createdPollIds.push(poll.id);

    // Reject profanity with 422 CONTENT_REJECTED and never echo the term
    const badBody = JSON.stringify({ kind: "text", texts: ["p0rn"] });
    const badRes = await castVote(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}/votes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(badBody)),
          "Idempotency-Key": `wc-bad-${Date.now()}-abcdef`,
        },
        body: badBody,
      }),
      { params: Promise.resolve({ id: poll.id }) },
    );
    expect(badRes.status).toBe(422);
    const badJson = (await badRes.json()) as { code: string; detail: string };
    expect(badJson.code).toBe("CONTENT_REJECTED");
    expect(badJson.detail).not.toContain("p0rn");

    // Submit valid multi-chip word-cloud response
    const body1 = JSON.stringify({
      kind: "text",
      texts: ["TypeScript", "Frameworks", "React"],
    });
    const res1 = await castVote(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}/votes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(body1)),
          "Idempotency-Key": `wc-v1-${Date.now()}-abcdef`,
        },
        body: body1,
      }),
      { params: Promise.resolve({ id: poll.id }) },
    );
    expect(res1.status).toBe(201);

    // Second voter submits near-duplicate "typescrpt"
    const body2 = JSON.stringify({
      kind: "text",
      texts: ["typescrpt", "framework"],
    });
    const res2 = await castVote(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}/votes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(body2)),
          "Idempotency-Key": `wc-v2-${Date.now()}-abcdef`,
        },
        body: body2,
      }),
      { params: Promise.resolve({ id: poll.id }) },
    );
    expect(res2.status).toBe(201);

    const resultsRes = await getResults(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}/results`),
      { params: Promise.resolve({ id: poll.id }) },
    );
    expect(resultsRes.status).toBe(200);
    const resultsJson = (await resultsRes.json()) as {
      data: { words: Array<{ text: string; count: number }> };
    };
    const tsEntry = resultsJson.data.words.find((w) => w.text === "TypeScript");
    expect(tsEntry?.count).toBe(2);

    const redisCount = await redis.zcard(`words:${poll.id}`);
    expect(redisCount).toBeGreaterThanOrEqual(2);
  });

  it("supports FREETEXT answers, one-upvote-per-voter, and creator hide moderation event", async () => {
    const rawAdminKey = `ft-admin-${Date.now()}`;
    const poll = await db.poll.create({
      data: {
        code: `FT${Date.now().toString().slice(-5)}`,
        adminKeyHash: hashAdminKey(rawAdminKey),
        question: "What should we improve next quarter?",
        type: "FREETEXT",
        allowUpvotes: true,
      },
    });
    createdPollIds.push(poll.id);

    const voteBody = JSON.stringify({
      kind: "text",
      text: "Faster CI builds and clearer docs",
    });
    const voteRes = await castVote(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}/votes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(voteBody)),
          "Idempotency-Key": `ft-v1-${Date.now()}-abcdef`,
        },
        body: voteBody,
      }),
      { params: Promise.resolve({ id: poll.id }) },
    );
    expect(voteRes.status).toBe(201);
    const voteJson = (await voteRes.json()) as {
      data: { results: { answers: Array<{ id: string; text: string; upvoteCount: number }> } };
    };
    const answerId = voteJson.data.results.answers[0]?.id;
    expect(answerId).toBeTruthy();

    // Upvote twice from same voter cookie -> increments once
    const upvoteRes1 = await upvoteAnswer(
      new NextRequest(
        `http://localhost:3000/api/v1/polls/${poll.id}/answers/${answerId}/upvote`,
        {
          method: "POST",
          headers: {
            cookie: voteRes.headers.get("set-cookie")?.split(";")[0] ?? "",
          },
        },
      ),
      { params: Promise.resolve({ id: poll.id, answerId: answerId! }) },
    );
    expect(upvoteRes1.status).toBe(200);
    const upJson1 = (await upvoteRes1.json()) as { data: { upvoteCount: number } };
    expect(upJson1.data.upvoteCount).toBe(1);

    const upvoteRes2 = await upvoteAnswer(
      new NextRequest(
        `http://localhost:3000/api/v1/polls/${poll.id}/answers/${answerId}/upvote`,
        {
          method: "POST",
          headers: {
            cookie: voteRes.headers.get("set-cookie")?.split(";")[0] ?? "",
          },
        },
      ),
      { params: Promise.resolve({ id: poll.id, answerId: answerId! }) },
    );
    const upJson2 = (await upvoteRes2.json()) as { data: { upvoteCount: number } };
    expect(upJson2.data.upvoteCount).toBe(1);

    // Creator hides answer -> emits moderation event and excludes from results
    const publishSpy = vi.spyOn(getRealtimeAdapter(), "publish");
    const modBody = JSON.stringify({ hidden: true });
    const modRes = await moderateAnswer(
      new NextRequest(
        `http://localhost:3000/api/v1/polls/${poll.id}/answers/${answerId}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "Content-Length": String(Buffer.byteLength(modBody)),
            "X-Admin-Key": rawAdminKey,
          },
          body: modBody,
        },
      ),
      { params: Promise.resolve({ id: poll.id, answerId: answerId! }) },
    );
    expect(modRes.status).toBe(200);
    expect(publishSpy).toHaveBeenCalledWith(
      `results:${poll.id}`,
      expect.objectContaining({
        type: "moderation",
        payload: expect.objectContaining({ action: "hide_answer", answerId }),
      }),
    );
    publishSpy.mockRestore();

    const afterResults = await getResults(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}/results`),
      { params: Promise.resolve({ id: poll.id }) },
    );
    const afterJson = (await afterResults.json()) as {
      data: { answers: Array<{ id: string }> };
    };
    expect(afterJson.data.answers).toHaveLength(0);
  });
});
