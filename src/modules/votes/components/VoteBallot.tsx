"use client";

import * as React from "react";
import { useMutation } from "@tanstack/react-query";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useOnlineStatus } from "@/components/providers";
import { ApiClientError, apiFetch } from "@/lib/api-client";
import type { PollDto, PollResultsDto } from "@/modules/polls/schema";
import type { VoteReceiptDto } from "@/modules/votes/schema";

export function VoteBallot({
  poll,
  onVoted,
}: {
  poll: PollDto;
  onVoted: (results: PollResultsDto) => void;
}) {
  const isOnline = useOnlineStatus();
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [hasVoted, setHasVoted] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [idempotencyKey] = React.useState(() =>
    typeof crypto !== "undefined" ? crypto.randomUUID() : String(Date.now()),
  );

  const voteMutation = useMutation({
    mutationFn: async (optionIds: string[]) => {
      const res = await apiFetch<VoteReceiptDto>(`/api/v1/polls/${poll.id}/votes`, {
        method: "POST",
        headers: {
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({ optionIds }),
      });
      return res.data;
    },
    onSuccess: (receipt) => {
      setHasVoted(true);
      setErrorMsg(null);
      onVoted(receipt.results);
    },
    onError: (err) => {
      if (err instanceof ApiClientError && err.code === "ALREADY_VOTED") {
        setHasVoted(true);
        setErrorMsg("You have already voted in this poll.");
      } else if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg("Could not submit your vote. Please try again.");
      }
    },
  });

  function toggleOption(optionId: string) {
    if (poll.allowMultiple) {
      setSelectedIds((prev) =>
        prev.includes(optionId) ? prev.filter((id) => id !== optionId) : [...prev, optionId],
      );
    } else {
      setSelectedIds([optionId]);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (selectedIds.length === 0) {
      setErrorMsg("Please select an option before voting.");
      return;
    }
    setErrorMsg(null);
    voteMutation.mutate(selectedIds);
  }

  if (poll.status === "CLOSED") {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Voting is closed</CardTitle>
          <CardDescription>This poll is no longer accepting new votes.</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  if (hasVoted) {
    return (
      <Card className="border-emerald-300 bg-emerald-50/70">
        <CardContent className="flex items-center gap-3 py-5">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
          <p className="text-sm font-semibold text-emerald-950">
            {errorMsg ?? "Thanks for voting! Live results are updating below."}
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Cast your vote</CardTitle>
        <CardDescription>
          {poll.allowMultiple ? "Select one or more options." : "Select one option."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div
            role={poll.allowMultiple ? "group" : "radiogroup"}
            aria-label={poll.title}
            className="space-y-2.5"
          >
            {poll.options.map((option) => {
              const checked = selectedIds.includes(option.id);
              return (
                <label
                  key={option.id}
                  className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3.5 text-sm font-medium transition-colors focus-within:ring-2 focus-within:ring-indigo-600 ${
                    checked
                      ? "border-indigo-700 bg-indigo-50 text-indigo-950"
                      : "border-slate-300 bg-white text-slate-900 hover:bg-slate-50"
                  }`}
                >
                  <input
                    type={poll.allowMultiple ? "checkbox" : "radio"}
                    name="poll-option"
                    value={option.id}
                    checked={checked}
                    onChange={() => toggleOption(option.id)}
                    className="h-4 w-4 border-slate-400 text-indigo-700 focus:ring-indigo-600"
                  />
                  <span className="flex-1">{option.label}</span>
                </label>
              );
            })}
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm font-medium text-red-900"
            >
              {errorMsg}
            </div>
          )}

          <Button
            type="submit"
            size="lg"
            className="w-full"
            disabled={voteMutation.isPending || selectedIds.length === 0 || !isOnline}
          >
            {voteMutation.isPending ? "Submitting Vote..." : "Submit Vote"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
