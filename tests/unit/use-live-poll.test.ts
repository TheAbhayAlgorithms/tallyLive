import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ResultsSnapshot } from "@/contracts";
import { useLivePoll } from "@/modules/realtime/useLivePoll";

function createWrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(QueryClientProvider, { client }, children);
  };
}

describe("useLivePoll", () => {
  const originalEventSource = globalThis.EventSource;
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.EventSource = originalEventSource;
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("degrades to ETag polling without crashing when EventSource is unavailable", async () => {
    // Simulate EventSource unavailable (e.g., restricted environment)
    // @ts-expect-error testing unavailable EventSource
    delete globalThis.EventSource;

    const initial: ResultsSnapshot = {
      pollId: "cm3x9a1b20000abc123def456",
      status: "OPEN",
      totalVotes: 1,
      options: [{ id: "cm3x9a1b20001abc123def456", label: "Yes", count: 1, percent: 100 }],
      updatedAt: "2026-11-30T00:00:00Z",
      version: 1,
    };

    const updated: ResultsSnapshot = {
      ...initial,
      totalVotes: 5,
      options: [{ id: "cm3x9a1b20001abc123def456", label: "Yes", count: 5, percent: 100 }],
      version: 5,
    };

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: updated }), {
        status: 200,
        headers: { ETag: '"v5"' },
      }),
    );
    globalThis.fetch = fetchMock;

    const { result } = renderHook(
      () => useLivePoll(initial.pollId, initial, { enabled: true }),
      { wrapper: createWrapper() },
    );

    await waitFor(() => {
      expect(result.current.snapshot?.totalVotes).toBe(5);
      expect(result.current.connection).toBe("live");
    });

    expect(fetchMock).toHaveBeenCalledWith(
      `/api/v1/polls/${initial.pollId}/results`,
      expect.any(Object),
    );
  });
});
