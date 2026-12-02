import { describe, expect, it } from "vitest";
import { computeQuizPoints, rankLeaderboard } from "@/modules/rounds/scoring";

describe("Feature 15 — Quiz scoring & leaderboard ranking", () => {
  const startsAt = new Date("2026-12-01T10:00:00.000Z");
  const endsAt = new Date("2026-12-01T10:00:30.000Z");

  it("awards 0 points and resets streak on incorrect answers", () => {
    expect(
      computeQuizPoints({
        basePoints: 1000,
        startsAt,
        endsAt,
        answeredAt: new Date("2026-12-01T10:00:02.000Z"),
        isCorrect: false,
        previousStreak: 4,
      }),
    ).toEqual({ pointsEarned: 0, newStreak: 0 });
  });

  it("decays speed bonus linearly and adds streak bonus on consecutive correct answers", () => {
    const instant = computeQuizPoints({
      basePoints: 1000,
      startsAt,
      endsAt,
      answeredAt: startsAt,
      isCorrect: true,
      previousStreak: 0,
    });
    expect(instant).toEqual({ pointsEarned: 1000, newStreak: 1 });

    const midpoint = computeQuizPoints({
      basePoints: 1000,
      startsAt,
      endsAt,
      answeredAt: new Date("2026-12-01T10:00:15.000Z"),
      isCorrect: true,
      previousStreak: 2,
    });
    // 500 base + 250 speed + 200 streak = 950
    expect(midpoint).toEqual({ pointsEarned: 950, newStreak: 3 });

    const atEnd = computeQuizPoints({
      basePoints: 1000,
      startsAt,
      endsAt,
      answeredAt: endsAt,
      isCorrect: true,
      previousStreak: 10, // capped at +500
    });
    expect(atEnd).toEqual({ pointsEarned: 1000, newStreak: 11 });
  });

  it("ranks leaderboard entries with competition ties (1, 1, 3)", () => {
    const t0 = new Date("2026-12-01T10:00:05.000Z");
    const t1 = new Date("2026-12-01T10:00:06.000Z");
    const ranked = rankLeaderboard([
      { voterId: "v1", displayName: "A", points: 1000, correctCount: 1, streak: 1, updatedAt: t0 },
      { voterId: "v2", displayName: "B", points: 1000, correctCount: 1, streak: 1, updatedAt: t1 },
      { voterId: "v3", displayName: "C", points: 750, correctCount: 1, streak: 1, updatedAt: t0 },
    ]);

    expect(ranked.map((r) => r.rank)).toEqual([1, 1, 3]);
  });
});
