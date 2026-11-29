import type { PollStatus, ResultsVisibility } from "@prisma/client";

export type ResultsHiddenReason = "NOT_VOTED" | "POLL_OPEN" | "CREATOR_ONLY";

export interface VisibilityCheckResult {
  allowed: boolean;
  reason?: ResultsHiddenReason;
}

export function computeEffectiveStatus(
  poll: { status: PollStatus; opensAt: Date | null; closesAt: Date | null },
  now: Date = new Date(),
): PollStatus {
  if (poll.status === "CLOSED") return "CLOSED";
  if (poll.closesAt && poll.closesAt.getTime() <= now.getTime()) return "CLOSED";
  if (poll.status === "DRAFT") {
    if (poll.opensAt && poll.opensAt.getTime() <= now.getTime()) return "OPEN";
    return "DRAFT";
  }
  return "OPEN";
}

export function canSeeResults(
  poll: {
    status: PollStatus;
    opensAt: Date | null;
    closesAt: Date | null;
    resultsVisibility: ResultsVisibility;
  },
  viewer: {
    hasVoted: boolean;
    isOwner: boolean;
  },
  now: Date = new Date(),
): VisibilityCheckResult {
  if (viewer.isOwner) {
    return { allowed: true };
  }

  const effectiveStatus = computeEffectiveStatus(poll, now);

  switch (poll.resultsVisibility) {
    case "ALWAYS":
      return { allowed: true };
    case "AFTER_VOTE":
      return viewer.hasVoted ? { allowed: true } : { allowed: false, reason: "NOT_VOTED" };
    case "AFTER_CLOSE":
      return effectiveStatus === "CLOSED"
        ? { allowed: true }
        : { allowed: false, reason: "POLL_OPEN" };
    case "CREATOR_ONLY":
      return { allowed: false, reason: "CREATOR_ONLY" };
  }
}
