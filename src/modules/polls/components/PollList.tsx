"use client";

import * as React from "react";
import Link from "next/link";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Lock, PlusCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useOnlineStatus } from "@/components/providers";
import { apiFetch } from "@/lib/api-client";
import type { PaginatedPollsMeta, PollDto } from "@/modules/polls/schema";

export function PollList() {
  const queryClient = useQueryClient();
  const isOnline = useOnlineStatus();

  const query = useInfiniteQuery({
    queryKey: ["creator-polls"],
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) => {
      const params = new URLSearchParams({ limit: "10" });
      if (pageParam) params.set("cursor", pageParam);
      return apiFetch<PollDto[], PaginatedPollsMeta>(`/api/v1/polls?${params.toString()}`);
    },
    getNextPageParam: (lastPage) =>
      lastPage.meta?.hasMore ? lastPage.meta.nextCursor : undefined,
  });

  const closeMutation = useMutation({
    mutationFn: async (pollId: string) => {
      return apiFetch<PollDto>(`/api/v1/polls/${pollId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "CLOSED" }),
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["creator-polls"] });
    },
  });

  if (query.isLoading) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading your polls">
        {[1, 2, 3].map((item) => (
          <div
            key={item}
            className="h-28 animate-pulse rounded-xl border border-slate-200 bg-slate-100"
          />
        ))}
      </div>
    );
  }

  if (query.isError) {
    return (
      <Card>
        <CardContent className="py-8 text-center">
          <p className="text-sm font-medium text-red-800" role="alert">
            {query.error instanceof Error ? query.error.message : "Failed to load your polls."}
          </p>
          <Button
            variant="outline"
            className="mt-4"
            onClick={() => void query.refetch()}
            disabled={!isOnline}
          >
            Try again
          </Button>
        </CardContent>
      </Card>
    );
  }

  const polls = query.data?.pages.flatMap((p) => p.data) ?? [];

  if (polls.length === 0) {
    return (
      <Card>
        <CardContent className="py-12 text-center">
          <p className="text-base font-semibold text-slate-900">No polls yet</p>
          <p className="mt-1 text-sm text-slate-600">
            Create your first live poll and share it with a link or QR code.
          </p>
          <Link href="/polls/new" className="mt-4 inline-block">
            <Button>
              <PlusCircle className="h-4 w-4" aria-hidden="true" />
              <span>Create your first poll</span>
            </Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {polls.map((poll) => (
        <Card key={poll.id}>
          <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Badge variant={poll.status === "OPEN" ? "success" : "muted"}>
                  {poll.status === "OPEN" ? "Open" : "Closed"}
                </Badge>
                <span className="text-xs font-medium text-slate-600">
                  {poll.totalVotes} {poll.totalVotes === 1 ? "vote" : "votes"}
                </span>
              </div>
              <CardTitle className="text-lg">{poll.title}</CardTitle>
              {poll.description && <CardDescription>{poll.description}</CardDescription>}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <Link href={`/p/${poll.slug}`}>
                <Button variant="outline" size="sm">
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  <span>Open</span>
                </Button>
              </Link>
              {poll.status === "OPEN" && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => closeMutation.mutate(poll.id)}
                  disabled={closeMutation.isPending || !isOnline}
                >
                  <Lock className="h-4 w-4" aria-hidden="true" />
                  <span>Close</span>
                </Button>
              )}
            </div>
          </CardHeader>
        </Card>
      ))}

      {query.hasNextPage && (
        <div className="flex justify-center pt-2">
          <Button
            variant="outline"
            onClick={() => void query.fetchNextPage()}
            disabled={query.isFetchingNextPage || !isOnline}
          >
            {query.isFetchingNextPage ? "Loading more..." : "Load more polls"}
          </Button>
        </div>
      )}
    </div>
  );
}
