import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { BASE58_ALPHABET, generatePollCode, isBlockedCode } from "@/lib/ids/code";
import type { CreatePollRepoInput, PollWithOptions } from "@/modules/polls/repo";
import { createPollService } from "@/modules/polls/service";

function makeCreatedPoll(overrides: Partial<PollWithOptions> = {}): PollWithOptions {
  const now = new Date();
  return {
    id: "cm3x9a1b20000abc123def456",
    code: "7Kp9mQx",
    ownerId: null,
    question: "Best TypeScript runtime?",
    description: null,
    type: "SINGLE",
    maxSelections: 1,
    status: "OPEN",
    resultsVisibility: "ALWAYS",
    requireLogin: false,
    allowAnonymousName: false,
    opensAt: null,
    closesAt: null,
    closedAt: null,
    totalVotes: 0,
    version: 1,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    options: [
      { id: "cm3x9a1b20001abc123def456", pollId: "cm3x9a1b20000abc123def456", label: "Node", position: 0, color: "#4338CA", voteCount: 0 },
      { id: "cm3x9a1b20002abc123def456", pollId: "cm3x9a1b20000abc123def456", label: "Bun", position: 1, color: "#0F766E", voteCount: 0 },
    ],
    ...overrides,
  };
}

describe("code generator & createPoll service", () => {
  it("generates 7-char base58 codes without ambiguous chars or blocked substrings", () => {
    for (let i = 0; i < 100; i++) {
      const code = generatePollCode();
      expect(code).toHaveLength(7);
      for (const ch of code) {
        expect(BASE58_ALPHABET).toContain(ch);
      }
      expect(isBlockedCode(code)).toBe(false);
    }
    expect(isBlockedCode("abfuck1")).toBe(true);
  });

  it("retries up to 5 times on code unique violation", async () => {
    const p2002 = new Prisma.PrismaClientKnownRequestError("Unique constraint", {
      code: "P2002",
      clientVersion: "6.0.0",
      meta: { target: ["code"] },
    });

    let calls = 0;
    const createMock = vi.fn(async (input: CreatePollRepoInput) => {
      calls++;
      if (calls < 3) throw p2002;
      return makeCreatedPoll({ code: input.code });
    });

    const service = createPollService({
      countOpenPollsByOwner: vi.fn(),
      createPollInTransaction: createMock,
      generateCode: () => (calls < 2 ? "DUP1111" : "7Kp9mQx"),
      appUrl: "http://localhost:3000",
    });

    const res = await service.createPoll(
      {
        question: "Best runtime?",
        type: "SINGLE",
        options: [{ label: "Node" }, { label: "Bun" }],
      },
      { kind: "anonymous", voterId: "v1" },
      { requestId: "req-1" },
    );

    expect(createMock).toHaveBeenCalledTimes(3);
    expect(res.code).toBe("7Kp9mQx");
    expect(res.adminKey).toBeTruthy();
    expect(res.adminUrl).toBe(`http://localhost:3000/p/7Kp9mQx/admin#key=${res.adminKey}`);

    const passedInput = createMock.mock.calls[2]?.[0];
    const expectedHash = crypto
      .createHash("sha256")
      .update(res.adminKey ?? "")
      .digest("hex");
    expect(passedInput?.adminKeyHash).toBe(expectedHash);
  });

  it("sets DRAFT status when opensAt is in the future", async () => {
    const createMock = vi.fn(async (input: CreatePollRepoInput) =>
      makeCreatedPoll({ status: input.status, ownerId: input.ownerId }),
    );
    const service = createPollService({
      countOpenPollsByOwner: vi.fn().mockResolvedValue(0),
      createPollInTransaction: createMock,
      generateCode: () => "7Kp9mQx",
      appUrl: "http://localhost:3000",
    });

    const futureOpens = new Date(Date.now() + 3_600_000).toISOString();
    const res = await service.createPoll(
      {
        question: "Scheduled poll?",
        type: "SINGLE",
        options: [{ label: "A" }, { label: "B" }],
        opensAt: futureOpens,
      },
      { kind: "user", userId: "cm3x9a1b20009abc123def456" },
      { requestId: "req-2" },
    );

    expect(res.status).toBe("DRAFT");
    expect(res.adminKey).toBeUndefined();
    expect(res.adminUrl).toBe("http://localhost:3000/p/7Kp9mQx/admin");
  });

  it("rejects logged-in creator with 20 or more open polls", async () => {
    const service = createPollService({
      countOpenPollsByOwner: vi.fn().mockResolvedValue(20),
      createPollInTransaction: vi.fn(),
      generateCode: () => "7Kp9mQx",
      appUrl: "http://localhost:3000",
    });

    await expect(
      service.createPoll(
        {
          question: "Too many polls?",
          type: "SINGLE",
          options: [{ label: "A" }, { label: "B" }],
        },
        { kind: "user", userId: "cm3x9a1b20009abc123def456" },
        { requestId: "req-3" },
      ),
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
  });
});
