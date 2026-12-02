import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SetEventSchema } from "@/contracts";
import {
  AdvancePollSetInputSchema,
  CreatePollSetInputSchema,
} from "@/modules/sets/schema";
import { ResultsBars } from "@/modules/votes/components/ResultsBars";

describe("Feature 13 — PollSet schemas & ResultsBars presenter variant", () => {
  it("validates PollSet creation, advance payloads, and SetEvent SSE schema", () => {
    const validSet = CreatePollSetInputSchema.safeParse({
      title: "All-Hands Q&A Deck",
      pollIds: ["cm00000000000000000000001", "cm00000000000000000000002"],
    });
    expect(validSet.success).toBe(true);

    const emptyPolls = CreatePollSetInputSchema.safeParse({
      title: "Empty Deck",
      pollIds: [],
    });
    expect(emptyPolls.success).toBe(false);

    const validAdvance = AdvancePollSetInputSchema.safeParse({
      currentPollId: "cm00000000000000000000001",
      targetPollId: "cm00000000000000000000002",
    });
    expect(validAdvance.success).toBe(true);

    const validEvent = SetEventSchema.safeParse({
      id: "12345",
      type: "set",
      ts: new Date().toISOString(),
      payload: {
        setId: "set-1",
        pollId: "cm00000000000000000000002",
        pollCode: "AbC12xY",
        index: 1,
      },
    });
    expect(validEvent.success).toBe(true);
  });

  it("renders ResultsBars in presenter size with 10 options and high-contrast theme", () => {
    const options = Array.from({ length: 10 }, (_, idx) => ({
      id: `opt-${idx}`,
      label: `Option ${idx + 1} with a descriptive label`,
      count: idx === 0 ? 40 : 6,
      percent: idx === 0 ? 42.6 : 6.4,
    }));

    render(
      <ResultsBars
        snapshot={{
          pollId: "poll-1",
          pollType: "SINGLE",
          status: "OPEN",
          totalVotes: 94,
          options,
          updatedAt: new Date().toISOString(),
          version: 2,
        }}
        size="presenter"
        stageTheme="high-contrast"
        hideHeader={true}
        animate={false}
      />,
    );

    const meters = screen.getAllByRole("meter");
    expect(meters).toHaveLength(10);
    expect(screen.getByText("Leading")).toBeInTheDocument();
  });
});
