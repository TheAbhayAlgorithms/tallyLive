import { describe, expect, it, vi } from "vitest";
import { GoneError, ValidationError } from "@/lib/errors";
import type { RealtimeAdapter } from "@/lib/realtime";
import type { PollRecord, PollRepo } from "@/modules/polls/repo";
import type { VoteRepo } from "@/modules/votes/repo";
import { createVoteService } from "@/modules/votes/service";

function makePollRecord(overrides: Partial<PollRecord> = {}): PollRecord {
  const now = new Date();
  return {
    id: "poll_1",
    slug: "slug1234",
    title: "Lunch spot?",
    description: null,
    status: "OPEN",
    allowMultiple: false,
    expiresAt: null,
    closedAt: null,
    creatorId: null,
    createdAt: now,
    updatedAt: now,
    options: [
      { id: "opt_1", label: "Tacos", position: 0, voteCount: 0 },
      { id: "opt_2", label: "Ramen", position: 1, voteCount: 0 },
    ],
    ...overrides,
  };
}

describe("voteService", () => {
  it("records a valid vote and publishes poll.updated", async () => {
    const openPoll = makePollRecord();
    const updatedPoll = makePollRecord({
      options: [
        { id: "opt_1", label: "Tacos", position: 0, voteCount: 1 },
        { id: "opt_2", label: "Ramen", position: 1, voteCount: 0 },
      ],
    });

    const polls: PollRepo = {
      create: vi.fn(),
      findByIdOrSlug: vi.fn().mockResolvedValue(openPoll),
      listByCreator: vi.fn(),
      closePoll: vi.fn(),
    };
    const votes: VoteRepo = {
      recordVotes: vi.fn().mockResolvedValue(updatedPoll),
    };
    const realtime: RealtimeAdapter = {
      publish: vi.fn().mockResolvedValue(undefined),
      subscribe: vi.fn(),
    };

    const service = createVoteService(votes, polls, realtime);
    const receipt = await service.castVote({
      pollIdOrSlug: "poll_1",
      rawInput: { optionIds: ["opt_1"] },
      voterHash: "hash_1",
      idempotencyKey: "idem_1",
    });

    expect(receipt.results.totalVotes).toBe(1);
    expect(receipt.results.options[0]?.percentage).toBe(100);
    expect(realtime.publish).toHaveBeenCalledWith(
      "poll:poll_1",
      expect.objectContaining({ type: "poll.updated" }),
    );
  });

  it("rejects voting on a closed poll with GoneError", async () => {
    const closedPoll = makePollRecord({ status: "CLOSED" });
    const polls: PollRepo = {
      create: vi.fn(),
      findByIdOrSlug: vi.fn().mockResolvedValue(closedPoll),
      listByCreator: vi.fn(),
      closePoll: vi.fn(),
    };
    const votes: VoteRepo = { recordVotes: vi.fn() };
    const realtime: RealtimeAdapter = { publish: vi.fn(), subscribe: vi.fn() };

    const service = createVoteService(votes, polls, realtime);
    await expect(
      service.castVote({
        pollIdOrSlug: "poll_1",
        rawInput: { optionIds: ["opt_1"] },
        voterHash: "hash_1",
        idempotencyKey: null,
      }),
    ).rejects.toBeInstanceOf(GoneError);
  });

  it("rejects multiple options on single-choice poll", async () => {
    const singlePoll = makePollRecord({ allowMultiple: false });
    const polls: PollRepo = {
      create: vi.fn(),
      findByIdOrSlug: vi.fn().mockResolvedValue(singlePoll),
      listByCreator: vi.fn(),
      closePoll: vi.fn(),
    };
    const votes: VoteRepo = { recordVotes: vi.fn() };
    const realtime: RealtimeAdapter = { publish: vi.fn(), subscribe: vi.fn() };

    const service = createVoteService(votes, polls, realtime);
    await expect(
      service.castVote({
        pollIdOrSlug: "poll_1",
        rawInput: { optionIds: ["opt_1", "opt_2"] },
        voterHash: "hash_1",
        idempotencyKey: null,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});
