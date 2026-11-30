import type { PollStatus } from "@prisma/client";
import { conflict } from "@/lib/errors";
import { computeEffectiveStatus } from "./visibility";

export type LifecycleTarget = PollStatus | "DELETED";

const ALLOWED_TRANSITIONS: Record<PollStatus, LifecycleTarget[]> = {
  DRAFT: ["OPEN", "CLOSED", "DELETED"],
  OPEN: ["CLOSED", "DELETED"],
  CLOSED: ["OPEN", "DELETED"],
};

export function effectiveStatus(
  poll: { status: PollStatus; opensAt: Date | null; closesAt: Date | null },
  now: Date = new Date(),
): PollStatus {
  return computeEffectiveStatus(poll, now);
}

export function assertValidTransition(
  currentStatus: PollStatus,
  target: LifecycleTarget,
  options?: {
    hasFutureOrClearedClosesAt?: boolean;
  },
): void {
  const allowed = ALLOWED_TRANSITIONS[currentStatus];
  if (!allowed.includes(target)) {
    throw conflict(
      `Cannot transition poll from ${currentStatus} to ${target}. Allowed transitions: ${allowed.join(", ")}`,
      "CONFLICT",
    );
  }

  if (currentStatus === "CLOSED" && target === "OPEN" && !options?.hasFutureOrClearedClosesAt) {
    throw conflict(
      `Cannot transition poll from CLOSED to OPEN without clearing or extending closesAt. Allowed transitions: ${allowed.join(", ")}`,
      "CONFLICT",
    );
  }
}
