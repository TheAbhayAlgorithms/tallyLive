"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Radio } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { apiFetch } from "@/lib/api-client";
import type { PollResultsDto } from "@/modules/polls/schema";

export function LiveResults({
  pollId,
  initialResults,
  sseEnabled,
}: {
  pollId: string;
  initialResults: PollResultsDto;
  sseEnabled: boolean;
}) {
  const queryClient = useQueryClient();
  const [connectionState, setConnectionState] = React.useState<
    "connecting" | "live" | "offline"
  >(sseEnabled ? "connecting" : "offline");

  const { data: results, isError, refetch } = useQuery({
    queryKey: ["poll-results", pollId],
    initialData: initialResults,
    queryFn: async () => {
      const res = await apiFetch<PollResultsDto>(`/api/v1/polls/${pollId}/results`);
      return res.data;
    },
    refetchInterval: sseEnabled ? false : 3000,
  });

  React.useEffect(() => {
    if (!sseEnabled) return;

    const es = new EventSource(`/api/v1/polls/${pollId}/stream`);

    es.onopen = () => {
      setConnectionState("live");
    };

    const handleUpdate = (event: MessageEvent<string>) => {
      try {
        const next = JSON.parse(event.data) as PollResultsDto;
        queryClient.setQueryData(["poll-results", pollId], next);
        setConnectionState("live");
      } catch {
        // Ignore malformed SSE payload
      }
    };

    es.addEventListener("poll.updated", handleUpdate);
    es.addEventListener("poll.closed", handleUpdate);

    es.onerror = () => {
      setConnectionState("offline");
    };

    return () => {
      es.removeEventListener("poll.updated", handleUpdate);
      es.removeEventListener("poll.closed", handleUpdate);
      es.close();
    };
  }, [pollId, queryClient, sseEnabled]);

  if (isError && !results) {
    return (
      <Card>
        <CardContent className="py-8 text-center">
          <p className="text-sm font-medium text-red-800" role="alert">
            Unable to load poll results.
          </p>
          <Button variant="outline" className="mt-3" onClick={() => void refetch()}>
            Retry
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <div>
          <CardTitle className="text-lg">Live Results</CardTitle>
          <p className="mt-0.5 text-sm text-slate-600" aria-live="polite">
            {results.totalVotes} {results.totalVotes === 1 ? "total vote" : "total votes"}
          </p>
        </div>

        <Badge
          variant={
            results.status === "CLOSED"
              ? "muted"
              : connectionState === "live"
                ? "success"
                : "default"
          }
        >
          <Radio className="h-3.5 w-3.5" aria-hidden="true" />
          <span>
            {results.status === "CLOSED"
              ? "Closed"
              : connectionState === "live"
                ? "Live"
                : "Connecting"}
          </span>
        </Badge>
      </CardHeader>

      <CardContent className="space-y-4">
        {results.options.map((option) => (
          <div key={option.id} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="font-semibold text-slate-900">{option.label}</span>
              <span className="shrink-0 font-mono text-xs font-semibold text-slate-700">
                {option.voteCount} ({option.percentage}%)
              </span>
            </div>
            <div
              role="progressbar"
              aria-label={option.label}
              aria-valuenow={option.percentage}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-3 w-full overflow-hidden rounded-full bg-slate-200"
            >
              <motion.div
                className="h-full rounded-full bg-indigo-700"
                initial={false}
                animate={{ width: `${option.percentage}%` }}
                transition={{ duration: 0.35, ease: "easeOut" }}
              />
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
