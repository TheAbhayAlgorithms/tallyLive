import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({
  auth: vi.fn().mockResolvedValue(null),
  hashPassword: vi.fn(),
  verifyPassword: vi.fn(),
}));

vi.mock("@/lib/redis", () => ({
  redis: { status: "ready", ping: vi.fn().mockResolvedValue("PONG") },
  createRedisClient: vi.fn(),
  checkRateLimit: vi.fn().mockResolvedValue({
    allowed: true,
    limit: 20,
    remaining: 19,
    resetEpochSeconds: 1_800_000_000,
    retryAfterSeconds: 0,
  }),
  getIdempotencyResult: vi.fn().mockResolvedValue(null),
  setIdempotencyResult: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/modules/polls/service", async () => {
  const actual = await vi.importActual<typeof import("@/modules/polls/service")>(
    "@/modules/polls/service",
  );
  return {
    ...actual,
    pollService: {
      createPoll: vi.fn().mockResolvedValue({
        id: "poll_123",
        slug: "slug1234",
        title: "Favorite DB?",
        description: null,
        status: "OPEN",
        allowMultiple: false,
        totalVotes: 0,
        expiresAt: null,
        closedAt: null,
        createdAt: "2026-11-30T10:00:00.000Z",
        creatorId: null,
        options: [
          { id: "opt_1", label: "Postgres", position: 0, voteCount: 0, percentage: 0 },
          { id: "opt_2", label: "SQLite", position: 1, voteCount: 0, percentage: 0 },
        ],
      }),
      getPollResults: vi.fn().mockResolvedValue({
        pollId: "poll_123",
        slug: "slug1234",
        status: "OPEN",
        totalVotes: 1,
        updatedAt: "2026-11-30T10:00:00.000Z",
        options: [
          { id: "opt_1", label: "Postgres", position: 0, voteCount: 1, percentage: 100 },
          { id: "opt_2", label: "SQLite", position: 1, voteCount: 0, percentage: 0 },
        ],
      }),
      listCreatorPolls: vi.fn().mockRejectedValue(new (await import("@/lib/errors")).UnauthorizedError()),
    },
  };
});

import { GET as getOpenApi } from "@/app/api/v1/openapi.json/route";
import { GET as getResults } from "@/app/api/v1/polls/[id]/results/route";
import { GET as listPolls, POST as createPoll } from "@/app/api/v1/polls/route";

describe("API v1 integration", () => {
  it("POST /api/v1/polls returns 201 with data envelope, X-Request-Id, and RateLimit headers", async () => {
    const req = new NextRequest("http://localhost:3000/api/v1/polls", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": "test-key-1",
      },
      body: JSON.stringify({
        title: "Favorite DB?",
        options: ["Postgres", "SQLite"],
      }),
    });

    const res = await createPoll(req, { params: Promise.resolve({}) });
    expect(res.status).toBe(201);
    expect(res.headers.get("X-Request-Id")).toBeTruthy();
    expect(res.headers.get("RateLimit-Limit")).toBe("20");
    expect(res.headers.get("RateLimit-Remaining")).toBe("19");

    const json = (await res.json()) as { data: { id: string; slug: string } };
    expect(json.data.id).toBe("poll_123");
  });

  it("GET /api/v1/polls returns RFC 9457 problem+json when unauthenticated", async () => {
    const req = new NextRequest("http://localhost:3000/api/v1/polls", {
      method: "GET",
    });

    const res = await listPolls(req, { params: Promise.resolve({}) });
    expect(res.status).toBe(401);
    expect(res.headers.get("Content-Type")).toContain("application/problem+json");

    const problem = (await res.json()) as {
      type: string;
      title: string;
      status: number;
      code: string;
      requestId: string;
      errors: unknown[];
    };
    expect(problem.status).toBe(401);
    expect(problem.code).toBe("UNAUTHORIZED");
    expect(problem.requestId).toBeTruthy();
    expect(Array.isArray(problem.errors)).toBe(true);
  });

  it("GET /api/v1/polls/[id]/results returns ETag and 304 on matching If-None-Match", async () => {
    const req1 = new NextRequest("http://localhost:3000/api/v1/polls/poll_123/results");
    const res1 = await getResults(req1, { params: Promise.resolve({ id: "poll_123" }) });
    expect(res1.status).toBe(200);

    const etag = res1.headers.get("ETag");
    expect(etag).toBeTruthy();

    const req2 = new NextRequest("http://localhost:3000/api/v1/polls/poll_123/results", {
      headers: { "If-None-Match": etag ?? "" },
    });
    const res2 = await getResults(req2, { params: Promise.resolve({ id: "poll_123" }) });
    expect(res2.status).toBe(304);
  });

  it("GET /api/v1/openapi.json serves a valid OpenAPI 3.1.0 document", async () => {
    const req = new NextRequest("http://localhost:3000/api/v1/openapi.json");
    const res = await getOpenApi(req, { params: Promise.resolve({}) });
    expect(res.status).toBe(200);

    const doc = (await res.json()) as { openapi: string; paths: Record<string, unknown> };
    expect(doc.openapi).toBe("3.1.0");
    expect(doc.paths["/api/v1/polls"]).toBeDefined();
    expect(doc.paths["/api/v1/polls/{id}/votes"]).toBeDefined();
  });
});
