"use client";

import * as React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Flame, Trophy } from "lucide-react";
import type { LeaderboardEntry } from "@/modules/rounds/schema";

export interface QuizLeaderboardProps {
  entries: LeaderboardEntry[];
  viewerEntry: LeaderboardEntry | null;
}

export function QuizLeaderboard({ entries, viewerEntry }: QuizLeaderboardProps) {
  const reducedMotion = Boolean(useReducedMotion());

  return (
    <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center gap-2">
        <Trophy className="h-4 w-4 text-amber-600" aria-hidden="true" />
        <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
          Quiz Leaderboard
        </h3>
      </div>

      {entries.length === 0 ? (
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Scores appear after the first round is revealed.
        </p>
      ) : (
        <ul className="space-y-2">
          {entries.map((entry) => (
            <motion.li
              key={entry.voterId}
              layout={!reducedMotion}
              className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-sm ${
                entry.isViewer
                  ? "border-indigo-400 bg-indigo-50/70 dark:border-indigo-700 dark:bg-indigo-950/50"
                  : "border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/60"
              }`}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-200 font-mono text-xs font-bold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                  {entry.rank}
                </span>
                <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                  {entry.displayName}
                  {entry.isViewer ? " (You)" : ""}
                </span>
                {entry.streak >= 2 && (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                    <Flame className="h-3 w-3" aria-hidden="true" />
                    {entry.streak}
                  </span>
                )}
              </div>

              <span className="shrink-0 font-mono font-bold tabular-nums text-indigo-800 dark:text-indigo-300">
                {entry.points} pts
              </span>
            </motion.li>
          ))}
        </ul>
      )}

      {viewerEntry && !entries.some((e) => e.voterId === viewerEntry.voterId) && (
        <div className="rounded-xl border border-indigo-300 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-900">
          Your rank: #{viewerEntry.rank} · {viewerEntry.points} pts
        </div>
      )}
    </section>
  );
}
