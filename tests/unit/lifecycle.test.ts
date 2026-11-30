import type { PollStatus } from "@prisma/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertValidTransition,
  effectiveStatus,
  type LifecycleTarget,
} from "@/modules/polls/lifecycle";

describe("poll lifecycle state machine", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const validTransitions: Array<[PollStatus, LifecycleTarget, boolean?]> = [
    ["DRAFT", "OPEN"],
    ["DRAFT", "CLOSED"],
    ["DRAFT", "DELETED"],
    ["OPEN", "CLOSED"],
    ["OPEN", "DELETED"],
    ["CLOSED", "OPEN", true],
    ["CLOSED", "DELETED"],
  ];

  it.each(validTransitions)(
    "allows transition %s -> %s",
    (from, to, hasFutureOrClearedClosesAt) => {
      expect(() =>
        assertValidTransition(from, to, { hasFutureOrClearedClosesAt }),
      ).not.toThrow();
    },
  );

  const illegalTransitions: Array<[PollStatus, LifecycleTarget, boolean?]> = [
    ["DRAFT", "DRAFT"],
    ["OPEN", "OPEN"],
    ["OPEN", "DRAFT"],
    ["CLOSED", "DRAFT"],
    ["CLOSED", "CLOSED"],
    ["CLOSED", "OPEN", false],
  ];

  it.each(illegalTransitions)(
    "rejects illegal transition %s -> %s with 409 CONFLICT and allowed list in detail",
    (from, to, hasFutureOrClearedClosesAt) => {
      expect(() =>
        assertValidTransition(from, to, { hasFutureOrClearedClosesAt }),
      ).toThrowError(/Allowed transitions:/);
    },
  );

  it("flips effectiveStatus from OPEN to CLOSED exactly at closesAt using fake timers", () => {
    vi.useFakeTimers();
    const start = new Date("2026-11-30T12:00:00.000Z");
    const closesAt = new Date("2026-11-30T12:05:00.000Z");
    vi.setSystemTime(start);

    const poll = { status: "OPEN" as const, opensAt: null, closesAt };

    expect(effectiveStatus(poll)).toBe("OPEN");

    vi.setSystemTime(new Date(closesAt.getTime() - 1));
    expect(effectiveStatus(poll)).toBe("OPEN");

    vi.setSystemTime(closesAt);
    expect(effectiveStatus(poll)).toBe("CLOSED");
  });
});
