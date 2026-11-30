import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { rateLimited } from "@/lib/errors";
import {
  cacheControlForPublicAlways,
  computeStrongETag,
  decodeCursor,
  encodeCursor,
  isIfNoneMatchHit,
  notModifiedResponse,
  runWithIdempotency,
  withHandler,
} from "@/lib/http";
import { GET as listPolls, POST as createPoll } from "@/app/api/v1/polls/route";
import { DELETE as deletePoll } from "@/app/api/v1/polls/[id]/route";
import { POST as createReport } from "@/app/api/v1/polls/[id]/reports/route";

vi.mock("@/lib/auth", () => ({
  auth: vi.fn().mockResolvedValue(null),
}));

describe("Module 4 API plumbing integration", () => {
  it("returns RFC 9457 problem+json on 422 validation error and echoes X-Request-Id", async () => {
    const req = new NextRequest("http://localhost:3000/api/v1/polls", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": "40",
        "X-Request-Id": "req-validation-1",
      },
      body: JSON.stringify({ question: "x", type: "SINGLE", options: [] }),
    });

    const res = await createPoll(req, { params: Promise.resolve({}) });
    expect(res.status).toBe(422);
    expect(res.headers.get("Content-Type")).toContain("application/problem+json");
    expect(res.headers.get("X-Request-Id")).toBe("req-validation-1");

    const body = (await res.json()) as {
      type: string;
      status: number;
      code: string;
      requestId: string;
      errors?: Array<{ path: string; message: string; code: string }>;
    };
    expect(body.type).toBe("https://pollpulse.dev/errors/VALIDATION_FAILED");
    expect(body.code).toBe("VALIDATION_FAILED");
    expect(body.requestId).toBe("req-validation-1");
    expect(Array.isArray(body.errors)).toBe(true);
    expect(body.errors?.length).toBeGreaterThan(0);
  });

  it("rejects non-JSON body with 415 and oversized body with 413", async () => {
    const req415 = new NextRequest("http://localhost:3000/api/v1/polls", {
      method: "POST",
      headers: {
        "Content-Type": "text/plain",
        "Content-Length": "10",
      },
      body: "plain text",
    });
    const res415 = await createPoll(req415, { params: Promise.resolve({}) });
    expect(res415.status).toBe(415);

    const req413 = new NextRequest("http://localhost:3000/api/v1/polls", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": String(20 * 1024),
      },
      body: JSON.stringify({ question: "a".repeat(20 * 1024) }),
    });
    const res413 = await createPoll(req413, { params: Promise.resolve({}) });
    expect(res413.status).toBe(413);
  });

  it("supports strong ETag and 304 Not Modified", () => {
    const etag = computeStrongETag({ version: 3, totalVotes: 42, status: "OPEN" });
    const req = new NextRequest("http://localhost:3000/api/v1/polls/7Kp9mQx/results", {
      headers: { "If-None-Match": etag },
    });

    expect(isIfNoneMatchHit(req, etag)).toBe(true);
    const res = notModifiedResponse(etag, cacheControlForPublicAlways(), "req-304");
    expect(res.status).toBe(304);
    expect(res.headers.get("ETag")).toBe(etag);
    expect(res.headers.get("X-Request-Id")).toBe("req-304");
    expect(res.headers.get("Cache-Control")).toBe("public, s-maxage=1, stale-while-revalidate=5");
  });

  it("handles idempotent replay and rejects conflicting body with 409 IDEMPOTENCY_CONFLICT", async () => {
    const key = `idem-test-${Date.now()}-123456`;
    const scope = "test:polls";
    const exec = vi.fn().mockResolvedValue({ status: 201, body: { id: "p1" } });

    const first = await runWithIdempotency({
      key,
      scope,
      rawBody: '{"question":"A?"}',
      execute: exec,
    });
    expect(first.replayed).toBe(false);
    expect(first.status).toBe(201);
    expect(exec).toHaveBeenCalledTimes(1);

    const replay = await runWithIdempotency({
      key,
      scope,
      rawBody: '{"question":"A?"}',
      execute: exec,
    });
    expect(replay.replayed).toBe(true);
    expect(replay.body).toEqual({ id: "p1" });
    expect(exec).toHaveBeenCalledTimes(1);

    await expect(
      runWithIdempotency({
        key,
        scope,
        rawBody: '{"question":"Different?"}',
        execute: exec,
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: "IDEMPOTENCY_CONFLICT",
    });
  });

  it("rejects tampered pagination cursors with 400", () => {
    const valid = encodeCursor({
      createdAt: new Date("2026-11-30T00:00:00.000Z"),
      id: "cm3x9a1b20000abc123def456",
    });
    const decoded = decodeCursor(valid);
    expect(decoded.id).toBe("cm3x9a1b20000abc123def456");

    const tampered = `${valid.slice(0, -2)}xx`;
    expect(() => decodeCursor(tampered)).toThrowError(/Tampered pagination cursor/);
    expect(() => decodeCursor("not-a-cursor")).toThrowError(/Invalid pagination cursor/);
  });

  it("emits RateLimit-* and Retry-After headers on 429", async () => {
    const handler = withHandler(async (_req, { ctx }) => {
      ctx.rateLimit = {
        allowed: false,
        limit: 30,
        remaining: 0,
        resetEpochSeconds: 1_800_000_060,
        retryAfterSeconds: 42,
      };
      throw rateLimited(42);
    });

    const req = new NextRequest("http://localhost:3000/api/v1/test");
    const res = await handler(req, { params: Promise.resolve({}) });

    expect(res.status).toBe(429);
    expect(res.headers.get("RateLimit-Limit")).toBe("30");
    expect(res.headers.get("RateLimit-Remaining")).toBe("0");
    expect(res.headers.get("RateLimit-Reset")).toBe("1800000060");
    expect(res.headers.get("Retry-After")).toBe("42");
    expect(res.headers.get("X-Request-Id")).toBeTruthy();
  });

  it("enforces auth guards and sets signed pp_voter cookie on anonymous requests", async () => {
    const listReq = new NextRequest("http://localhost:3000/api/v1/polls");
    const listRes = await listPolls(listReq, { params: Promise.resolve({}) });
    expect(listRes.status).toBe(401);
    expect(listRes.headers.get("Set-Cookie")).toContain("pp_voter=");

    const delReq = new NextRequest("http://localhost:3000/api/v1/polls/7Kp9mQx", {
      method: "DELETE",
    });
    const delRes = await deletePoll(delReq, { params: Promise.resolve({ id: "7Kp9mQx" }) });
    expect(delRes.status).toBe(403);

    const reportBody = JSON.stringify({ reason: "SPAM" });
    const stubReq = new NextRequest("http://localhost:3000/api/v1/polls/7Kp9mQx/reports", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": String(Buffer.byteLength(reportBody)),
        "x-forwarded-for": `10.1.${Math.floor(Math.random() * 200) + 1}.${Math.floor(Math.random() * 200) + 1}`,
      },
      body: reportBody,
    });
    const stubRes = await createReport(stubReq, { params: Promise.resolve({ id: "7Kp9mQx" }) });
    expect(stubRes.status).toBe(501);
    expect(stubRes.headers.get("X-Request-Id")).toBeTruthy();
  });
});

// Keep z import used for type completeness
void z;
