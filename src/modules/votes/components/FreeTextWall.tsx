"use client";

import * as React from "react";
import { EyeOff, ThumbsUp } from "lucide-react";
import type { FreeTextAnswer } from "@/contracts";

export interface FreeTextWallProps {
  pollCode: string;
  answers: FreeTextAnswer[];
  allowUpvotes: boolean;
  canModerate?: boolean;
  onHideAnswer?: (answerId: string) => void;
}

export function FreeTextWall({
  pollCode,
  answers,
  allowUpvotes,
  canModerate = false,
  onHideAnswer,
}: FreeTextWallProps) {
  const [sortBy, setSortBy] = React.useState<"upvotes" | "newest">(
    allowUpvotes ? "upvotes" : "newest",
  );
  const [localUpvotedIds, setLocalUpvotedIds] = React.useState<Set<string>>(
    () => new Set(answers.filter((a) => a.viewerUpvoted).map((a) => a.id)),
  );
  const [upvoteOffsets, setUpvoteOffsets] = React.useState<Map<string, number>>(
    () => new Map(),
  );
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const sortedAnswers = React.useMemo(() => {
    const copy = [...answers];
    if (sortBy === "upvotes") {
      copy.sort((a, b) => b.upvoteCount - a.upvoteCount || b.createdAt.localeCompare(a.createdAt));
    } else {
      copy.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
    return copy;
  }, [answers, sortBy]);

  async function handleUpvote(answer: FreeTextAnswer) {
    if (!allowUpvotes || busyId === answer.id || localUpvotedIds.has(answer.id)) {
      return;
    }
    setBusyId(answer.id);
    setLocalUpvotedIds((prev) => new Set(prev).add(answer.id));
    setUpvoteOffsets((prev) => {
      const next = new Map(prev);
      next.set(answer.id, 1);
      return next;
    });

    try {
      const res = await fetch(
        `/api/v1/polls/${pollCode}/answers/${answer.id}/upvote`,
        { method: "POST" },
      );
      if (!res.ok) {
        setLocalUpvotedIds((prev) => {
          const next = new Set(prev);
          next.delete(answer.id);
          return next;
        });
        setUpvoteOffsets((prev) => {
          const next = new Map(prev);
          next.delete(answer.id);
          return next;
        });
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            Responses
          </h2>
          <p className="text-sm text-slate-600 tabular-nums dark:text-slate-400">
            {answers.length} {answers.length === 1 ? "answer" : "answers"}
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-950">
          {allowUpvotes && (
            <button
              type="button"
              aria-pressed={sortBy === "upvotes"}
              onClick={() => setSortBy("upvotes")}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                sortBy === "upvotes"
                  ? "bg-white text-indigo-700 shadow-xs dark:bg-slate-800 dark:text-indigo-300"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
              }`}
            >
              Most upvoted
            </button>
          )}
          <button
            type="button"
            aria-pressed={sortBy === "newest"}
            onClick={() => setSortBy("newest")}
            className={`rounded-lg px-2.5 py-1 text-xs font-semibold cursor-pointer ${
              sortBy === "newest"
                ? "bg-white text-indigo-700 shadow-xs dark:bg-slate-800 dark:text-indigo-300"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
            }`}
          >
            Newest first
          </button>
        </div>
      </div>

      {sortedAnswers.length === 0 ? (
        <p className="rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          No responses yet. Share your thoughts!
        </p>
      ) : (
        <div className="columns-1 gap-3 space-y-3 sm:columns-2">
          {sortedAnswers.map((ans) => {
            const isUpvoted = Boolean(ans.viewerUpvoted) || localUpvotedIds.has(ans.id);
            const displayCount = Math.max(
              ans.upvoteCount,
              ans.upvoteCount + (ans.viewerUpvoted ? 0 : upvoteOffsets.get(ans.id) ?? 0),
            );

            return (
              <article
                key={ans.id}
                className="break-inside-avoid rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60"
              >
                <p className="whitespace-pre-wrap break-words text-sm text-slate-900 dark:text-slate-100">
                  {ans.text}
                </p>
                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {new Date(ans.createdAt).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>

                  <div className="flex items-center gap-2">
                    {allowUpvotes && (
                      <button
                        type="button"
                        disabled={isUpvoted || busyId === ans.id}
                        onClick={() => void handleUpvote(ans)}
                        aria-label={`Upvote answer (${displayCount})`}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-semibold transition cursor-pointer ${
                          isUpvoted
                            ? "border-indigo-300 bg-indigo-50 text-indigo-800 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200"
                            : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        }`}
                      >
                        <ThumbsUp className="h-3 w-3" aria-hidden="true" />
                        <span className="tabular-nums">{displayCount}</span>
                      </button>
                    )}

                    {canModerate && onHideAnswer && (
                      <button
                        type="button"
                        onClick={() => onHideAnswer(ans.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-xs font-semibold text-red-800 hover:bg-red-100 cursor-pointer dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
                      >
                        <EyeOff className="h-3 w-3" aria-hidden="true" />
                        <span>Hide</span>
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
