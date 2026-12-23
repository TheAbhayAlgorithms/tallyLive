import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createEmbedToken } from "@/modules/embed/token";

const POLL_A_ID = "claaaaaaaaaaaaaaaaaaaaaaa";
const POLL_B_ID = "clbbbbbbbbbbbbbbbbbbbbbbb";
const POLL_DISABLED_ID = "clccccccccccccccccccccccc";
const OPT_A_ID = "clddddddddddddddddddddddd";
const OPT_B_ID = "cleeeeeeeeeeeeeeeeeeeeeee";

const pollStore = new Map<
  string,
  {
    id: string;
    code: string;
    embedEnabled: boolean;
    allowedOrigins: string[];
    deletedAt: Date | null;
  }
>();

const mockCheckRateLimit = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    poll: {
      findFirst: vi.fn(
        async ({ where }: { where: { OR?: Array<{ id?: string; code?: string }> } }) => {
          const clauses = where.OR ?? [];
          for (const poll of pollStore.values()) {
            if (poll.deletedAt !== null) continue;
            for (const clause of clauses) {
              if (
                (clause.id && poll.id === clause.id) ||
                (clause.code && poll.code === clause.code)
              ) {
                return { id: poll.id, embedEnabled: poll.embedEnabled, deletedAt: poll.deletedAt };
              }
            }
          }
          return null;
        },
      ),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        return pollStore.get(where.id) ?? null;
      }),
    },
  },
}));

vi.mock("@/lib/http/ratelimit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/http/ratelimit")>();
  return {
    ...actual,
    checkRateLimit: (...args: unknown[]) => mockCheckRateLimit(...args),
  };
});

vi.mock("@/lib/http/idempotency", () => ({
  extractIdempotencyKey: vi.fn(() => "idem-test-key-123456"),
  runWithIdempotency: vi.fn(
    async ({ execute }: { execute: () => Promise<{ status: number; body: unknown }> }) => {
      const res = await execute();
      return { status: res.status, body: res.body, replayed: false };
    },
  ),
}));

vi.mock("@/lib/abuse", () => ({
  checkBotUserAgentHeuristics: vi.fn(),
  recordVoteBurstTelemetry: vi.fn(async () => {}),
}));

vi.mock("@/modules/votes/service", () => ({
  voteService: {
    castVote: vi.fn(async (pollId: string) => ({
      voteId: "vote-1",
      pollId,
      viewer: { kind: "anonymous", hasVoted: true, canSeeResults: true },
    })),
    upvoteFreeTextAnswer: vi.fn(async () => ({ answerId: "ans-1", upvotes: 1 })),
  },
}));

vi.mock("@/modules/moderation/service", () => ({
  submitPollReport: vi.fn(async () => ({ reportId: "rep-1", duplicate: false })),
}));

import { POST as issueEmbedToken } from "@/app/api/v1/embed/token/route";
import { POST as castVote } from "@/app/api/v1/polls/[id]/votes/route";
import { POST as upvoteAnswer } from "@/app/api/v1/polls/[id]/answers/[answerId]/upvote/route";
import { POST as reportPoll } from "@/app/api/v1/polls/[id]/reports/route";

describe("Embed token scoping and rate limiting", () => {
  beforeEach(() => {
    pollStore.clear();
    pollStore.set(POLL_A_ID, {
      id: POLL_A_ID,
      code: "CODEA1",
      embedEnabled: true,
      allowedOrigins: [],
      deletedAt: null,
    });
    pollStore.set(POLL_B_ID, {
      id: POLL_B_ID,
      code: "CODEB2",
      embedEnabled: true,
      allowedOrigins: [],
      deletedAt: null,
    });
    pollStore.set(POLL_DISABLED_ID, {
      id: POLL_DISABLED_ID,
      code: "CODED3",
      embedEnabled: false,
      allowedOrigins: [],
      deletedAt: null,
    });

    mockCheckRateLimit.mockReset();
    mockCheckRateLimit.mockResolvedValue({
      allowed: true,
      limit: 30,
      remaining: 29,
      resetEpochSeconds: Math.floor(Date.now() / 1000) + 60,
      retryAfterSeconds: 0,
    });
  });

  it("rejects with 403 when a token issued for poll A is used to vote on poll B", async () => {
    const { token } = createEmbedToken(POLL_A_ID);
    const body = JSON.stringify({ kind: "single", optionId: OPT_B_ID });

    const res = await castVote(
      new NextRequest(`http://localhost:3000/api/v1/polls/${POLL_B_ID}/votes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(body)),
          "Idempotency-Key": "idem-cross-poll-1234",
          Authorization: `Bearer ${token}`,
        },
        body,
      }),
      { params: Promise.resolve({ id: POLL_B_ID }) },
    );

    expect(res.status).toBe(403);
  });

  it("allows matching poll by id or code when embedEnabled is true, and rejects when embedEnabled is false", async () => {
    const { token: tokenA } = createEmbedToken(POLL_A_ID);
    const body = JSON.stringify({ kind: "single", optionId: OPT_A_ID });

    const byCodeRes = await castVote(
      new NextRequest("http://localhost:3000/api/v1/polls/CODEA1/votes", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(body)),
          "Idempotency-Key": "idem-code-a-1234",
          Authorization: `Bearer ${tokenA}`,
        },
        body,
      }),
      { params: Promise.resolve({ id: "CODEA1" }) },
    );
    expect(byCodeRes.status).toBe(201);

    const { token: disabledToken } = createEmbedToken(POLL_DISABLED_ID);
    const disabledRes = await castVote(
      new NextRequest(`http://localhost:3000/api/v1/polls/${POLL_DISABLED_ID}/votes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(body)),
          "Idempotency-Key": "idem-disabled-1234",
          Authorization: `Bearer ${disabledToken}`,
        },
        body,
      }),
      { params: Promise.resolve({ id: POLL_DISABLED_ID }) },
    );
    expect(disabledRes.status).toBe(403);
  });

  it("rejects cross-poll embed tokens on upvoting and reporting routes", async () => {
    const { token } = createEmbedToken(POLL_A_ID);

    const upvoteRes = await upvoteAnswer(
      new NextRequest(`http://localhost:3000/api/v1/polls/${POLL_B_ID}/answers/ans-1/upvote`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }),
      { params: Promise.resolve({ id: POLL_B_ID, answerId: "ans-1" }) },
    );
    expect(upvoteRes.status).toBe(403);

    const reportBody = JSON.stringify({ reason: "SPAM", details: "spam" });
    const reportRes = await reportPoll(
      new NextRequest(`http://localhost:3000/api/v1/polls/${POLL_B_ID}/reports`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(reportBody)),
          Authorization: `Bearer ${token}`,
        },
        body: reportBody,
      }),
      { params: Promise.resolve({ id: POLL_B_ID }) },
    );
    expect(reportRes.status).toBe(403);
  });

  it("enforces per-IP rate limiting on /api/v1/embed/token", async () => {
    mockCheckRateLimit.mockResolvedValueOnce({
      allowed: false,
      limit: 30,
      remaining: 0,
      resetEpochSeconds: Math.floor(Date.now() / 1000) + 60,
      retryAfterSeconds: 42,
    });

    const body = JSON.stringify({ pollId: POLL_A_ID });
    const res = await issueEmbedToken(
      new NextRequest("http://localhost:3000/api/v1/embed/token", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(body)),
        },
        body,
      }),
      { params: Promise.resolve({}) },
    );

    expect(res.status).toBe(429);
    expect(mockCheckRateLimit).toHaveBeenCalledWith(
      expect.objectContaining({
        key: expect.stringMatching(/^embed-token:ip:/),
      }),
    );
  });
});
