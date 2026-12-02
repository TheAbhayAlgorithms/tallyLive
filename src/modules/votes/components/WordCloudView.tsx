"use client";

import * as React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Cloud, Table2 } from "lucide-react";
import type { WordCount } from "@/contracts";
import { computeWordCloudLayout } from "@/modules/votes/word-layout";

export interface WordCloudViewProps {
  words: WordCount[];
  totalVotes: number;
}

export function WordCloudView({ words, totalVotes }: WordCloudViewProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const [viewMode, setViewMode] = React.useState<"cloud" | "table">("cloud");
  const [selectedWord, setSelectedWord] = React.useState<WordCount | null>(null);

  const placed = React.useMemo(
    () => computeWordCloudLayout(words, { width: 640, height: 360 }),
    [words],
  );

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            Word Cloud
          </h2>
          <p className="text-sm text-slate-600 tabular-nums dark:text-slate-400">
            {totalVotes} {totalVotes === 1 ? "response" : "responses"} · {words.length}{" "}
            unique {words.length === 1 ? "term" : "terms"}
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-950">
          <button
            type="button"
            aria-pressed={viewMode === "cloud"}
            onClick={() => setViewMode("cloud")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold cursor-pointer ${
              viewMode === "cloud"
                ? "bg-white text-indigo-700 shadow-xs dark:bg-slate-800 dark:text-indigo-300"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
            }`}
          >
            <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Cloud</span>
          </button>
          <button
            type="button"
            aria-pressed={viewMode === "table"}
            onClick={() => setViewMode("table")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold cursor-pointer ${
              viewMode === "table"
                ? "bg-white text-indigo-700 shadow-xs dark:bg-slate-800 dark:text-indigo-300"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
            }`}
          >
            <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Table view</span>
          </button>
        </div>
      </div>

      {words.length === 0 ? (
        <p className="rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          No words submitted yet. Be the first to contribute!
        </p>
      ) : viewMode === "cloud" ? (
        <div className="space-y-2">
          <div className="overflow-hidden rounded-xl border border-slate-100 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/60">
            <svg
              viewBox="0 0 640 360"
              role="img"
              aria-label={`Word cloud of ${words.length} terms`}
              className="h-auto w-full select-none"
            >
              {placed.map((w) => (
                <motion.text
                  key={w.text}
                  x={w.x}
                  y={w.y}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill={w.color}
                  fontSize={w.fontSize}
                  fontWeight={700}
                  initial={reducedMotion ? false : { opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1, x: w.x, y: w.y }}
                  transition={
                    reducedMotion
                      ? { duration: 0 }
                      : { type: "spring", stiffness: 140, damping: 18 }
                  }
                  className="cursor-pointer hover:opacity-80"
                  onClick={() => setSelectedWord({ text: w.text, count: w.count })}
                >
                  <title>{`${w.text}: ${w.count}`}</title>
                  {w.text}
                </motion.text>
              ))}
            </svg>
          </div>
          {selectedWord && (
            <p
              role="status"
              className="rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200"
            >
              {selectedWord.text}: {selectedWord.count}{" "}
              {selectedWord.count === 1 ? "submission" : "submissions"}
            </p>
          )}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-600 dark:bg-slate-950 dark:text-slate-400">
              <tr>
                <th className="px-3 py-2">Term</th>
                <th className="px-3 py-2 text-right">Count</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {words.map((w) => (
                <tr key={w.text}>
                  <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">
                    {w.text}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {w.count}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
