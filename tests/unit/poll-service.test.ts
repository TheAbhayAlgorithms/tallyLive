import { describe, expect, it, vi } from "vitest";
import { ForbiddenError, NotFoundError, UnauthorizedError } from "@/lib/errors";
import type { RealtimeAdapter } from "@/lib/realtime";
import type { PollRecord, PollRepo } from "@/modules/polls/repo";
import { computeEffectiveStatus, createPollService } from "@/modules/polls/service";

function makePollRecord(overrides: Partial<PollRecord> = {}): PollRecord {
  const now = new Date("2026-11-30T10:00:00.000Z");
  return {
    id: "poll_1",
    slug: "abc12345",
    title: "Best TypeScript runtime?",
    description: null,
    status: "OPEN",
    allowMultiple: false,
    expiresAt: null,
    closedAt: null,
    creatorId: "user_1",
    createdAt: now,
    updatedAt: now,
    options: [
      { id: "opt_1", label: "Node.js", position: 0, voteCount: 3 },
      { id: "opt_2", label: "Bun", position: 1, voteCount: 1 },
    ],
    ...overrides,
  };
}

function makeFakeRealtime(): RealtimeAdapter {
  return {
    publish: vi.fn().mockResolvedValue(undefined),
    subscribe: vi.fn().mockResolvedValue(async () => {}),
  };
}

describe("pollService", () => {
  it("computes effective status from server clock", () => {
    const pastExpiry = makePollRecord({ expiresAt: new Date("2026-11-30T09:00:00.000Z") });
    const futureExpiry = makePollRecord({ expiresAt: new Date("2026-11-30T11:00:00.000Z") });
    const now = new Date("2026-11-30T10:00:00.000Z");

    expect(computeEffectiveStatus(pastExpiry, now)).toBe("CLOSED");
    expect(computeEffectiveStatus(futureExpiry, now)).toBe("OPEN");
  });

  it("creates a poll and maps percentages accurately", async () => {
    const record = makePollRecord();
    const repo: PollRepo = {
      create: vi.fn().mockResolvedValue(record),
      findByIdOrSlug: vi.fn(),
      listByCreator: vi.fn(),
      closePoll: vi.fn(),
    };
    const service = createPollService(repo, makeFakeRealtime());

    const dto = await service.createPoll(
      {
        title: "Best TypeScript runtime?",
        options: ["Node.js", "Bun"],
        expiresInMinutes: 60,
      },
      "user_1",
    );

    expect(dto.totalVotes).toBe(4);
    expect(dto.options[0]?.percentage).toBe(75);
    expect(dto.options[1]?.percentage).toBe(25);
    expect(repo.create).toHaveBeenCalledOnce();
  });

  it("rejects closing a poll by non-owner or unauthenticated user", async () => {
    const record = makePollRecord({ creatorId: "user_1" });
    const repo: PollRepo = {
      create: vi.fn(),
      findByIdOrSlug: vi.fn().mockResolvedValue(record),
      listByCreator: vi.fn(),
      closePoll: vi.fn(),
    };
    const service = createPollService(repo, makeFakeRealtime());

    await expect(service.closePoll("poll_1", null)).rejects.toBeInstanceOf(UnauthorizedError);
    await expect(service.closePoll("poll_1", "user_2")).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("closes a poll and publishes poll.closed event", async () => {
    const openRecord = makePollRecord({ status: "OPEN" });
    const closedRecord = makePollRecord({ status: "CLOSED", closedAt: new Date() });
    const repo: PollRepo = {
      create: vi.fn(),
      findByIdOrSlug: vi.fn().mockResolvedValue(openRecord),
      listByCreator: vi.fn(),
      closePoll: vi.fn().mockResolvedValue(closedRecord),
    };
    const realtime = makeFakeRealtime();
    const service = createPollService(repo, realtime);

    const result = await service.closePoll("poll_1", "user_1");
    expect(result.status).toBe("CLOSED");
    expect(realtime.publish).toHaveBeenCalledWith(
      "poll:poll_1",
      expect.objectContaining({ type: "poll.closed" }),
    );
  });

  it("throws NotFoundError for unknown poll", async () => {
    const repo: PollRepo = {
      create: vi.fn(),
      findByIdOrSlug: vi.fn().mockResolvedValue(null),
      listByCreator: vi.fn(),
      closePoll: vi.fn(),
    };
    const service = createPollService(repo, makeFakeRealtime());

    await expect(service.getPoll("missing")).rejects.toBeInstanceOf(NotFoundError);
  });
});
