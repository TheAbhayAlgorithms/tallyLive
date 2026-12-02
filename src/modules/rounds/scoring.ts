export interface QuizPointsInput {
  basePoints: number;
  startsAt: Date;
  endsAt: Date;
  answeredAt: Date;
  isCorrect: boolean;
  previousStreak: number;
}

export interface QuizPointsResult {
  pointsEarned: number;
  newStreak: number;
}

/**
 * Pure quiz scoring function:
 * - Wrong answer -> 0 points, streak resets to 0.
 * - Correct answer -> 50% base points + up to 50% speed bonus (linearly decaying)
 *   + streak bonus (100 pts per prior consecutive correct answer, capped at 500).
 */
export function computeQuizPoints(input: QuizPointsInput): QuizPointsResult {
  if (!input.isCorrect) {
    return { pointsEarned: 0, newStreak: 0 };
  }

  const totalMs = Math.max(1000, input.endsAt.getTime() - input.startsAt.getTime());
  const elapsedMs = Math.min(
    totalMs,
    Math.max(0, input.answeredAt.getTime() - input.startsAt.getTime()),
  );
  const speedRatio = 1 - elapsedMs / totalMs;

  const base = Math.round(input.basePoints * 0.5);
  const speedBonus = Math.round(input.basePoints * 0.5 * speedRatio);
  const streakBonus =
    input.previousStreak > 0 ? Math.min(500, input.previousStreak * 100) : 0;

  return {
    pointsEarned: base + speedBonus + streakBonus,
    newStreak: input.previousStreak + 1,
  };
}

export interface RawScoreRow {
  voterId: string;
  displayName: string;
  points: number;
  correctCount: number;
  streak: number;
  updatedAt: Date;
}

export interface RankedScoreRow extends RawScoreRow {
  rank: number;
}

/**
 * Ranks leaderboard rows with standard competition ranking (1, 1, 3 on exact point+correct ties).
 */
export function rankLeaderboard(rows: RawScoreRow[]): RankedScoreRow[] {
  const sorted = [...rows].sort(
    (a, b) =>
      b.points - a.points ||
      b.correctCount - a.correctCount ||
      a.updatedAt.getTime() - b.updatedAt.getTime(),
  );

  let currentRank = 1;
  return sorted.map((row, idx) => {
    if (idx > 0) {
      const prev = sorted[idx - 1];
      if (
        prev &&
        (prev.points !== row.points || prev.correctCount !== row.correctCount)
      ) {
        currentRank = idx + 1;
      }
    }
    return {
      ...row,
      rank: currentRank,
    };
  });
}
