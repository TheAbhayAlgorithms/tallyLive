export interface IrvOption {
  id: string;
  position: number;
  label?: string;
}

export interface IrvRound {
  round: number;
  counts: Record<string, number>;
  eliminated?: string;
  eliminatedOptionId?: string | null;
  winnerOptionId?: string | null;
  exhausted: number;
}

export interface IrvResult {
  rounds: IrvRound[];
  winner: string | null;
}

interface WeightedBallot {
  prefs: number[];
  weight: number;
  cursor: number;
}

/**
 * Computes Instant-Runoff Voting (IRV) rounds from ranked ballots.
 *
 * Rules:
 * 1. Count first active (non-eliminated) preference on each ballot.
 * 2. If any candidate achieves strictly > 50% of active (non-exhausted) ballots, they win.
 * 3. Otherwise eliminate the candidate with the fewest active votes.
 *    Ties broken by: (a) earlier-round counts backwards, (b) lowest total Borda score,
 *    (c) deterministic option position order.
 * 4. Transfer eliminated candidates' ballots to next active preference; exhausted ballots
 *    drop out of the active denominator.
 */
export function computeInstantRunoff(
  ballots: ReadonlyArray<ReadonlyArray<string>>,
  options: ReadonlyArray<IrvOption>,
): IrvResult {
  const sortedOptions = [...options].sort((a, b) => a.position - b.position);
  const optionCount = sortedOptions.length;

  if (optionCount === 0) {
    return { rounds: [], winner: null };
  }

  const indexById = new Map<string, number>();
  sortedOptions.forEach((opt, idx) => {
    indexById.set(opt.id, idx);
  });

  // Compress identical valid ballots to achieve < 10 ms even for 10,000+ ballots
  const grouped = new Map<string, WeightedBallot>();
  const bordaScores = new Float64Array(optionCount);

  for (const rawBallot of ballots) {
    const prefs: number[] = [];
    const seen = new Set<number>();

    for (const optId of rawBallot) {
      const idx = indexById.get(optId);
      if (idx !== undefined && !seen.has(idx)) {
        seen.add(idx);
        bordaScores[idx] = (bordaScores[idx] ?? 0) + (optionCount - prefs.length);
        prefs.push(idx);
      }
    }

    if (prefs.length === 0) continue;

    const key = prefs.join(",");
    const existing = grouped.get(key);
    if (existing) {
      existing.weight += 1;
    } else {
      grouped.set(key, { prefs, weight: 1, cursor: 0 });
    }
  }

  const weightedBallots = Array.from(grouped.values());
  const totalNonEmptyBallots = weightedBallots.reduce((acc, b) => acc + b.weight, 0);

  if (totalNonEmptyBallots === 0) {
    const zeroCounts: Record<string, number> = {};
    for (const opt of sortedOptions) {
      zeroCounts[opt.id] = 0;
    }
    return {
      rounds: [{ round: 1, counts: zeroCounts, exhausted: 0, winnerOptionId: null }],
      winner: null,
    };
  }

  const eliminated = new Uint8Array(optionCount);
  const roundCountHistory: number[][] = [];
  const rounds: IrvRound[] = [];

  for (let roundNum = 1; roundNum <= optionCount; roundNum++) {
    const roundCounts = new Array<number>(optionCount).fill(0);
    let exhausted = 0;

    for (const ballot of weightedBallots) {
      while (ballot.cursor < ballot.prefs.length) {
        const prefIdx = ballot.prefs[ballot.cursor];
        if (prefIdx !== undefined && eliminated[prefIdx] === 0) {
          break;
        }
        ballot.cursor += 1;
      }

      if (ballot.cursor >= ballot.prefs.length) {
        exhausted += ballot.weight;
      } else {
        const activePref = ballot.prefs[ballot.cursor];
        if (activePref !== undefined) {
          roundCounts[activePref] = (roundCounts[activePref] ?? 0) + ballot.weight;
        }
      }
    }

    const activeTotal = totalNonEmptyBallots - exhausted;
    const countsRecord: Record<string, number> = {};
    const activeIndices: number[] = [];

    for (let idx = 0; idx < optionCount; idx++) {
      const opt = sortedOptions[idx];
      if (!opt) continue;
      if (eliminated[idx] === 0) {
        countsRecord[opt.id] = roundCounts[idx] ?? 0;
        activeIndices.push(idx);
      } else {
        countsRecord[opt.id] = 0;
      }
    }

    // Majority winner check (> 50% of active non-exhausted ballots)
    let winnerIdx: number | null = null;
    if (activeTotal > 0) {
      for (const idx of activeIndices) {
        if ((roundCounts[idx] ?? 0) * 2 > activeTotal) {
          winnerIdx = idx;
          break;
        }
      }
    }

    if (winnerIdx !== null) {
      const winnerOpt = sortedOptions[winnerIdx];
      const winnerId = winnerOpt?.id ?? null;
      rounds.push({
        round: roundNum,
        counts: countsRecord,
        exhausted,
        winnerOptionId: winnerId,
      });
      return { rounds, winner: winnerId };
    }

    if (activeTotal === 0 || activeIndices.length <= 1) {
      rounds.push({
        round: roundNum,
        counts: countsRecord,
        exhausted,
        winnerOptionId: null,
      });
      return { rounds, winner: null };
    }

    // Find candidate(s) with minimum votes among active candidates
    let minVotes = Infinity;
    for (const idx of activeIndices) {
      const v = roundCounts[idx] ?? 0;
      if (v < minVotes) minVotes = v;
    }

    let tied = activeIndices.filter((idx) => (roundCounts[idx] ?? 0) === minVotes);

    // Tie-breaker 1: earlier-round counts backwards
    if (tied.length > 1) {
      for (let prev = roundCountHistory.length - 1; prev >= 0 && tied.length > 1; prev--) {
        const prevCounts = roundCountHistory[prev];
        if (!prevCounts) continue;
        let prevMin = Infinity;
        for (const idx of tied) {
          const v = prevCounts[idx] ?? 0;
          if (v < prevMin) prevMin = v;
        }
        tied = tied.filter((idx) => (prevCounts[idx] ?? 0) === prevMin);
      }
    }

    // Tie-breaker 2: lowest total Borda score
    if (tied.length > 1) {
      let minBorda = Infinity;
      for (const idx of tied) {
        const score = bordaScores[idx] ?? 0;
        if (score < minBorda) minBorda = score;
      }
      tied = tied.filter((idx) => (bordaScores[idx] ?? 0) === minBorda);
    }

    // Tie-breaker 3: deterministic by option position (lowest position index in sortedOptions)
    const elimIdx = tied[0];
    if (elimIdx === undefined) {
      rounds.push({
        round: roundNum,
        counts: countsRecord,
        exhausted,
        winnerOptionId: null,
      });
      return { rounds, winner: null };
    }

    eliminated[elimIdx] = 1;
    roundCountHistory.push(roundCounts);
    const elimId = sortedOptions[elimIdx]?.id;

    rounds.push({
      round: roundNum,
      counts: countsRecord,
      ...(elimId ? { eliminated: elimId, eliminatedOptionId: elimId } : {}),
      exhausted,
    });
  }

  return { rounds, winner: null };
}
