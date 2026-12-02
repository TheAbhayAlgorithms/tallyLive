import { describe, expect, it } from "vitest";
import { computeInstantRunoff, type IrvOption } from "@/modules/votes/irv";

function opts(...ids: string[]): IrvOption[] {
  return ids.map((id, position) => ({ id, position, label: id }));
}

describe("Feature 8 — Instant-Runoff Voting (IRV) golden & property tests", () => {
  it("1. Majority in Round 1 wins immediately without eliminations", () => {
    const options = opts("A", "B", "C");
    const ballots = [
      ["A", "B"],
      ["A", "C"],
      ["A"],
      ["B", "C"],
      ["C", "B"],
    ];

    const result = computeInstantRunoff(ballots, options);
    expect(result.winner).toBe("A");
    expect(result.rounds).toHaveLength(1);
    expect(result.rounds[0]?.counts).toEqual({ A: 3, B: 1, C: 1 });
    expect(result.rounds[0]?.winnerOptionId).toBe("A");
  });

  it("2. Multi-round transfer: lowest candidate eliminated and ballots transfer to winner", () => {
    const options = opts("A", "B", "C");
    // Round 1: A=4, B=3, C=2 -> C eliminated, C's 2 ballots go to B -> Round 2: B=5, A=4 -> B wins
    const ballots = [
      ["A", "C"],
      ["A", "C"],
      ["A", "C"],
      ["A"],
      ["B", "C"],
      ["B", "C"],
      ["B"],
      ["C", "B"],
      ["C", "B"],
    ];

    const result = computeInstantRunoff(ballots, options);
    expect(result.winner).toBe("B");
    expect(result.rounds).toHaveLength(2);
    expect(result.rounds[0]).toMatchObject({
      round: 1,
      counts: { A: 4, B: 3, C: 2 },
      eliminatedOptionId: "C",
      exhausted: 0,
    });
    expect(result.rounds[1]).toMatchObject({
      round: 2,
      counts: { A: 4, B: 5, C: 0 },
      winnerOptionId: "B",
      exhausted: 0,
    });
  });

  it("3. Tie in elimination broken by earlier-round counts, Borda score, then option position", () => {
    const options = opts("A", "B", "C", "D");
    // Round 1: A=3, B=2, C=2, D=1 -> D eliminated (its ballot goes to A? No, goes to C? Wait:)
    // Let's force A & B to tie at 2 in Round 2 while A led B in Round 1!
    // Round 1: C=3, A=2, B=2? No, make Round 1: A=2, B=1, D=1, C=3 -> B=1 & D=1 tie?
    // Even clearer: Round 1: C=4, A=3, B=2, D=2 -> wait, make total=11: C=4, A=3, B=2, D=2.
    // Suppose D had fewer Borda points than B -> D eliminated first; then in Round 2 if tied, earlier round breaks it.
    // Let's test earlier-round tie-break directly:
    // 10 ballots: Round 1: A=3, B=2, C=4, D=1 -> D eliminated, D's 1 vote transfers to B -> Round 2: A=3, B=3, C=4!
    // In Round 2, A=3 & B=3 tie for lowest! Earlier Round 1: A had 3 vs B had 2 -> B is eliminated!
    const earlierRoundBallots = [
      ["C"],
      ["C"],
      ["C"],
      ["C"],
      ["A"],
      ["A"],
      ["A"],
      ["B"],
      ["B"],
      ["D", "B"],
    ];
    const earlierResult = computeInstantRunoff(earlierRoundBallots, options);
    expect(earlierResult.rounds[0]?.eliminatedOptionId).toBe("D");
    expect(earlierResult.rounds[1]?.eliminatedOptionId).toBe("B");

    // Test Borda tie-break in Round 1 (3-way tie at 1 first-choice, A=1 with high 2nd prefs vs B=1 with zero 2nd prefs):
    const bordaOptions = opts("A", "B", "C");
    const bordaBallots = [
      ["C", "A"],
      ["C", "A"],
      ["A", "C"],
      ["B"],
    ];
    // Round 1 counts: C=2 (not >50% of 4 since 2 is 50%, not strictly >50%), A=1, B=1.
    // Earlier rounds empty. Borda: C has 3+3+2=8; A has 2+2+3=7; B has 3 -> B has lowest Borda -> B eliminated!
    const bordaResult = computeInstantRunoff(bordaBallots, bordaOptions);
    expect(bordaResult.rounds[0]?.eliminatedOptionId).toBe("B");
  });

  it("4. Exhausted ballots drop out of active denominator", () => {
    const options = opts("A", "B", "C");
    // Round 1: A=4, B=3, C=3 (total 10). All 3 C voters left 2nd pref blank -> become exhausted.
    //Wait: tie-breaker breaks B vs C (Borda picks A/B/C cleanly if C has lower Borda).
    const ballots = [
      ["A", "B"],
      ["A", "B"],
      ["A", "B"],
      ["A", "B"],
      ["B", "A"],
      ["B", "A"],
      ["B", "A"],
      ["C"],
      ["C"],
    ];
    // Total 9: A=4 (not >4.5), B=3, C=2 -> C eliminated -> C's 2 ballots exhaust -> Round 2: A=4, B=3, exhausted=2, active=7 -> 4/7 > 50% -> A wins!
    const result = computeInstantRunoff(ballots, options);
    expect(result.winner).toBe("A");
    expect(result.rounds).toHaveLength(2);
    expect(result.rounds[1]?.exhausted).toBe(2);
    expect(result.rounds[1]?.counts).toEqual({ A: 4, B: 3, C: 0 });
  });

  it("5. All ballots identical crowns unanimous Round 1 winner", () => {
    const options = opts("A", "B", "C");
    const ballots = Array.from({ length: 12 }, () => ["B", "C", "A"]);
    const result = computeInstantRunoff(ballots, options);
    expect(result.winner).toBe("B");
    expect(result.rounds).toHaveLength(1);
    expect(result.rounds[0]?.counts.B).toBe(12);
  });

  it("6. Single option poll settles immediately in Round 1", () => {
    const result = computeInstantRunoff([["Solo"], ["Solo"]], opts("Solo"));
    expect(result.winner).toBe("Solo");
    expect(result.rounds).toHaveLength(1);
    expect(result.rounds[0]?.counts).toEqual({ Solo: 2 });
  });

  it("7. No ballots returns empty 0-count Round 1 with null winner", () => {
    const result = computeInstantRunoff([], opts("A", "B"));
    expect(result.winner).toBeNull();
    expect(result.rounds).toHaveLength(1);
    expect(result.rounds[0]?.counts).toEqual({ A: 0, B: 0 });
    expect(result.rounds[0]?.exhausted).toBe(0);
  });

  it("8. Condorcet-vs-IRV disagreement (squeeze out): Condorcet winner B loses IRV to C", () => {
    const options = opts("A", "B", "C");
    // Classic Condorcet vs IRV center-squeeze example:
    // 4: A > B > C
    // 4: C > B > A
    // 3: B > C > A
    // Total = 11.
    // Condorcet pairwise: B beats A (7 vs 4) AND B beats C (7 vs 4) -> B is Condorcet winner!
    // IRV Round 1: A=4, C=4, B=3 -> B has fewest votes & is eliminated!
    // B's 3 ballots transfer to C -> Round 2: C=7, A=4 -> C wins IRV!
    const ballots = [
      ...Array.from({ length: 4 }, () => ["A", "B", "C"]),
      ...Array.from({ length: 4 }, () => ["C", "B", "A"]),
      ...Array.from({ length: 3 }, () => ["B", "C", "A"]),
    ];

    const result = computeInstantRunoff(ballots, options);
    expect(result.rounds[0]?.eliminatedOptionId).toBe("B");
    expect(result.winner).toBe("C");
    expect(result.rounds[1]?.counts).toEqual({ A: 4, B: 0, C: 7 });
  });

  it("Property test: winner ALWAYS holds strict majority (>50%) of active ballots in last round", () => {
    const candidates = ["opt1", "opt2", "opt3", "opt4", "opt5"];
    const pollOptions = opts(...candidates);

    // Deterministic seeded PRNG for repeatable runs
    let seed = 42;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };

    for (let trial = 0; trial < 50; trial++) {
      const ballotCount = 1 + Math.floor(rand() * 80);
      const ballots: string[][] = [];

      for (let b = 0; b < ballotCount; b++) {
        const shuffled = [...candidates].sort(() => rand() - 0.5);
        const depth = 1 + Math.floor(rand() * candidates.length);
        ballots.push(shuffled.slice(0, depth));
      }

      const result = computeInstantRunoff(ballots, pollOptions);
      expect(result.winner).toBeTruthy();
      const lastRound = result.rounds.at(-1);
      expect(lastRound).toBeDefined();

      const activeVotes = Object.values(lastRound?.counts ?? {}).reduce((a, b) => a + b, 0);
      const winnerVotes = lastRound?.counts[result.winner ?? ""] ?? 0;
      expect(winnerVotes * 2).toBeGreaterThan(activeVotes);
    }
  });

  it("Performance: computes IRV on 10,000 ranked ballots in under 50 ms", () => {
    const candidates = ["C1", "C2", "C3", "C4", "C5", "C6"];
    const pollOptions = opts(...candidates);
    const ballots: string[][] = [];

    for (let i = 0; i < 10_000; i++) {
      const offset = i % candidates.length;
      const rotated = [...candidates.slice(offset), ...candidates.slice(0, offset)];
      ballots.push(rotated);
    }

    const start = performance.now();
    const result = computeInstantRunoff(ballots, pollOptions);
    const elapsed = performance.now() - start;

    expect(result.winner).toBeTruthy();
    expect(elapsed).toBeLessThan(50);
  });
});
