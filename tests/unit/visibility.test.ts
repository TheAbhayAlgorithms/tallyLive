import type { PollStatus, ResultsVisibility } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { canSeeResults, type ResultsHiddenReason } from "@/modules/polls/visibility";

describe("canSeeResults matrix (modes x viewer states x poll states)", () => {
  const cases: Array<{
    mode: ResultsVisibility;
    status: PollStatus;
    hasVoted: boolean;
    isOwner: boolean;
    expectedAllowed: boolean;
    expectedReason?: ResultsHiddenReason;
  }> = [
    // ALWAYS
    { mode: "ALWAYS", status: "OPEN", hasVoted: false, isOwner: false, expectedAllowed: true },
    { mode: "ALWAYS", status: "OPEN", hasVoted: true, isOwner: false, expectedAllowed: true },
    { mode: "ALWAYS", status: "CLOSED", hasVoted: false, isOwner: false, expectedAllowed: true },
    { mode: "ALWAYS", status: "OPEN", hasVoted: false, isOwner: true, expectedAllowed: true },

    // AFTER_VOTE
    { mode: "AFTER_VOTE", status: "OPEN", hasVoted: false, isOwner: false, expectedAllowed: false, expectedReason: "NOT_VOTED" },
    { mode: "AFTER_VOTE", status: "OPEN", hasVoted: true, isOwner: false, expectedAllowed: true },
    { mode: "AFTER_VOTE", status: "CLOSED", hasVoted: false, isOwner: false, expectedAllowed: false, expectedReason: "NOT_VOTED" },
    { mode: "AFTER_VOTE", status: "OPEN", hasVoted: false, isOwner: true, expectedAllowed: true },

    // AFTER_CLOSE
    { mode: "AFTER_CLOSE", status: "OPEN", hasVoted: false, isOwner: false, expectedAllowed: false, expectedReason: "POLL_OPEN" },
    { mode: "AFTER_CLOSE", status: "OPEN", hasVoted: true, isOwner: false, expectedAllowed: false, expectedReason: "POLL_OPEN" },
    { mode: "AFTER_CLOSE", status: "CLOSED", hasVoted: false, isOwner: false, expectedAllowed: true },
    { mode: "AFTER_CLOSE", status: "OPEN", hasVoted: false, isOwner: true, expectedAllowed: true },

    // CREATOR_ONLY
    { mode: "CREATOR_ONLY", status: "OPEN", hasVoted: false, isOwner: false, expectedAllowed: false, expectedReason: "CREATOR_ONLY" },
    { mode: "CREATOR_ONLY", status: "OPEN", hasVoted: true, isOwner: false, expectedAllowed: false, expectedReason: "CREATOR_ONLY" },
    { mode: "CREATOR_ONLY", status: "CLOSED", hasVoted: true, isOwner: false, expectedAllowed: false, expectedReason: "CREATOR_ONLY" },
    { mode: "CREATOR_ONLY", status: "OPEN", hasVoted: false, isOwner: true, expectedAllowed: true },
  ];

  it.each(cases)(
    "$mode / $status / voted=$hasVoted / owner=$isOwner -> allowed=$expectedAllowed",
    ({ mode, status, hasVoted, isOwner, expectedAllowed, expectedReason }) => {
      const res = canSeeResults(
        { status, opensAt: null, closesAt: null, resultsVisibility: mode },
        { hasVoted, isOwner },
        new Date(),
      );
      expect(res.allowed).toBe(expectedAllowed);
      expect(res.reason).toBe(expectedReason);
    },
  );
});
