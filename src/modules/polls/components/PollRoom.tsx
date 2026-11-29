"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { SharePollCard } from "@/modules/polls/components/SharePollCard";
import type { PollDto, PollResultsDto } from "@/modules/polls/schema";
import { LiveResults } from "@/modules/votes/components/LiveResults";
import { VoteBallot } from "@/modules/votes/components/VoteBallot";

export function PollRoom({
  poll,
  qrEnabled,
  sseEnabled,
}: {
  poll: PollDto;
  qrEnabled: boolean;
  sseEnabled: boolean;
}) {
  const queryClient = useQueryClient();

  const initialResults: PollResultsDto = {
    pollId: poll.id,
    slug: poll.slug,
    status: poll.status,
    totalVotes: poll.totalVotes,
    updatedAt: poll.createdAt,
    options: poll.options,
  };

  function handleVoted(nextResults: PollResultsDto) {
    queryClient.setQueryData(["poll-results", poll.id], nextResults);
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={poll.status === "OPEN" ? "success" : "muted"}>
            {poll.status === "OPEN" ? "Open for voting" : "Closed"}
          </Badge>
          {poll.allowMultiple && <Badge variant="default">Multiple choice</Badge>}
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
          {poll.title}
        </h1>
        {poll.description && <p className="text-base text-slate-700">{poll.description}</p>}
      </header>

      <VoteBallot poll={poll} onVoted={handleVoted} />
      <LiveResults pollId={poll.id} initialResults={initialResults} sseEnabled={sseEnabled} />
      <SharePollCard slug={poll.slug} qrEnabled={qrEnabled} />
    </div>
  );
}
