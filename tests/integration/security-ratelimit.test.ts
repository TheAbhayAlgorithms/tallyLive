import crypto from "crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { env } from "@/config/env";
import { db } from "@/lib/db";
import { checkRateLimit, verifySignedVoterCookie } from "@/lib/http";
import { redis } from "@/lib/redis";
import { POST as createPoll } from "@/app/api/v1/polls/route";
import { POST as castVote } from "@/app/api/v1/polls/[id]/votes/route";

describe("Feature 10 — Rate limiting, CSRF, and rotated cookie secrets", () => {
  const createdPollIds: string[] = [];
  let testPollCode = "";
  let testOptionId = "";

  beforeAll(async () => {
    const poll = await db.poll.create({
      data: {
        code: `SEC${Date.now().toString().slice(-4)}`,
        question: "Security integration test?",
        type: "SINGLE",
        status: "OPEN",
        options: {
          create: [
            { label: "Alpha", position: 0 },
            { label: "Beta", position: 1 },
          ],
        },
      },
      include: { options: true },
    });
    createdPollIds.push(poll.id);
    testPollCode = poll.code;
    testOptionId = poll.options[0]?.id ?? "";
  });

  afterAll(async () => {
    if (createdPollIds.length > 0) {
      await db.poll.deleteMany({ where: { id: { in: createdPollIds } } });
    }
  });

  it("enforces Redis ZSET sliding window via checkRateLimit and emits 429 headers on overflow", async () => {
    const uniqueKey = `test-sec-${Date.now()}`;
    const r1 = await checkRateLimit({ key: uniqueKey, limit: 2, windowSeconds: 30 });
    const r2 = await checkRateLimit({ key: uniqueKey, limit: 2, windowSeconds: 30 });
    const r3 = await checkRateLimit({ key: uniqueKey, limit: 2, windowSeconds: 30 });

    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(r3.remaining).toBe(0);
    expect(r3.retryAfterSeconds).toBeGreaterThan(0);

    await redis.del(`rl:sw:${uniqueKey}`).catch(() => {});
  });

  it("blocks cross-origin POST requests with 403 CSRF protection", async () => {
    const body = JSON.stringify({
      question: "Cross origin poll attempt?",
      type: "SINGLE",
      options: [{ label: "Yes" }, { label: "No" }],
    });

    const badOriginReq = new NextRequest("http://localhost:3000/api/v1/polls", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": String(Buffer.byteLength(body)),
        Origin: "https://evil.example",
      },
      body,
    });
    const badOriginRes = await createPoll(badOriginReq, { params: Promise.resolve({}) });
    expect(badOriginRes.status).toBe(403);

    const voteBody = JSON.stringify({ kind: "single", optionId: testOptionId });
    const crossSiteReq = new NextRequest(
      `http://localhost:3000/api/v1/polls/${testPollCode}/votes`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(voteBody)),
          "Sec-Fetch-Site": "cross-site",
        },
        body: voteBody,
      },
    );
    const crossSiteRes = await castVote(crossSiteReq, {
      params: Promise.resolve({ id: testPollCode }),
    });
    expect(crossSiteRes.status).toBe(403);
  });

  it("supports dual-secret voter cookie verification during VOTER_COOKIE_SECRET rotation", () => {
    const prevSecret = "previous-rotation-secret-123456";
    const originalPrev = env.VOTER_COOKIE_SECRET_PREVIOUS;
    (env as { VOTER_COOKIE_SECRET_PREVIOUS: string }).VOTER_COOKIE_SECRET_PREVIOUS = prevSecret;

    try {
      const token = "0123456789abcdef0123456789abcdef";
      const prevSig = crypto
        .createHmac("sha256", prevSecret)
        .update(`voter:${token}`)
        .digest("base64url")
        .slice(0, 22);

      expect(verifySignedVoterCookie(`${token}.${prevSig}`)).toBe(token);
      expect(verifySignedVoterCookie(`${token}.tamperedSig1234567890`)).toBeNull();
    } finally {
      (env as { VOTER_COOKIE_SECRET_PREVIOUS: string }).VOTER_COOKIE_SECRET_PREVIOUS = originalPrev;
    }
  });
});
