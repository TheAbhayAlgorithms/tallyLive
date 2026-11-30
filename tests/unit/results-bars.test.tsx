import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ResultsSnapshot } from "@/contracts";
import { ResultsBars } from "@/modules/votes/components/ResultsBars";
import { computeLargestRemainderPercentages } from "@/modules/votes/rounding";

let mockReducedMotion = false;

vi.mock("framer-motion", async () => {
  const actual = await vi.importActual<typeof import("framer-motion")>("framer-motion");
  return {
    ...actual,
    useReducedMotion: () => mockReducedMotion,
  };
});

function makeSnapshot(
  counts: number[],
  status: "OPEN" | "CLOSED" = "OPEN",
): ResultsSnapshot {
  const totalVotes = counts.reduce((s, c) => s + c, 0);
  return {
    pollId: "cm3x9a1b20000abc123def456",
    status,
    totalVotes,
    options: counts.map((count, idx) => ({
      id: `cm3x9a1b2000${idx}abc123def456`,
      label: `Option ${idx + 1}`,
      count,
      percent: totalVotes > 0 ? Math.round((count / totalVotes) * 1000) / 10 : 0,
    })),
    updatedAt: "2026-11-30T12:00:00Z",
    version: 1,
  };
}

describe("computeLargestRemainderPercentages", () => {
  it("sums to exactly 100 across 20 random vote distributions", () => {
    for (let trial = 0; trial < 20; trial++) {
      const optionCount = 2 + (trial % 8);
      const options = Array.from({ length: optionCount }, (_, idx) => ({
        id: `opt_${idx}`,
        count: Math.floor(Math.random() * 500) + 1,
      }));
      const map = computeLargestRemainderPercentages(options);
      const sum = Array.from(map.values()).reduce((a, b) => a + b, 0);
      expect(sum).toBe(100);
    }
  });

  it("returns 0 for all options when totalVotes is 0", () => {
    const map = computeLargestRemainderPercentages([
      { id: "a", count: 0 },
      { id: "b", count: 0 },
    ]);
    expect(map.get("a")).toBe(0);
    expect(map.get("b")).toBe(0);
  });
});

describe("<ResultsBars />", () => {
  it("renders zero-vote state with 'Be the first to vote'", () => {
    render(<ResultsBars snapshot={makeSnapshot([0, 0])} />);
    expect(screen.getByText("Be the first to vote")).toBeInTheDocument();
    const meters = screen.getAllByRole("meter");
    expect(meters).toHaveLength(2);
    expect(meters[0]).toHaveAttribute("aria-valuenow", "0");
  });

  it("handles ties explicitly with 'Tied for first'", () => {
    render(<ResultsBars snapshot={makeSnapshot([10, 10, 5])} />);
    expect(screen.getAllByText("Tied for first")).toHaveLength(2);
    expect(screen.queryByText("Leading")).not.toBeInTheDocument();
  });

  it("highlights leader and viewer choice and toggles sort order", () => {
    const snap = makeSnapshot([3, 7]);
    render(
      <ResultsBars
        snapshot={snap}
        viewerChoice={[snap.options[0]?.id ?? ""]}
      />,
    );

    expect(screen.getByText("Leading")).toBeInTheDocument();
    expect(screen.getByText("Your vote")).toBeInTheDocument();

    const toggle = screen.getByRole("button", { name: "Original order" });
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: "Sort by votes" })).toBeInTheDocument();
  });

  it("renders cleanly when prefers-reduced-motion is enabled", () => {
    mockReducedMotion = true;
    render(<ResultsBars snapshot={makeSnapshot([4, 6])} animate={true} />);
    expect(screen.getByText("Leading")).toBeInTheDocument();
    mockReducedMotion = false;
  });
});
