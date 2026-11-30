"use client";

import * as React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowUpDown, Check, Crown } from "lucide-react";
import type { ResultsSnapshot } from "@/contracts";
import { computeLargestRemainderPercentages } from "@/modules/votes/rounding";

export interface ResultsBarsProps {
  snapshot: ResultsSnapshot;
  viewerChoice?: string[];
  animate?: boolean;
}

interface AnimatedNumberProps {
  value: number;
  animate: boolean;
}

function AnimatedNumber({ value, animate }: AnimatedNumberProps) {
  const reducedMotion = useReducedMotion();
  const [display, setDisplay] = React.useState(value);
  const prevRef = React.useRef(value);

  React.useEffect(() => {
    if (!animate || reducedMotion || prevRef.current === value) {
      prevRef.current = value;
      setDisplay(value);
      return;
    }

    const start = prevRef.current;
    const diff = value - start;
    const durationMs = 220;
    const startTime = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      setDisplay(Math.round(start + diff * progress));
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        prevRef.current = value;
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [value, animate, reducedMotion]);

  return <span className="tabular-nums">{display}</span>;
}

interface ResultBarRowProps {
  id: string;
  label: string;
  count: number;
  percent: number;
  isLeader: boolean;
  isTied: boolean;
  isViewerChoice: boolean;
  animate: boolean;
  reducedMotion: boolean;
}

const ResultBarRow = React.memo(function ResultBarRow({
  label,
  count,
  percent,
  isLeader,
  isTied,
  isViewerChoice,
  animate,
  reducedMotion,
}: ResultBarRowProps) {
  const shouldAnimate = animate && !reducedMotion;

  return (
    <motion.div
      layout={shouldAnimate}
      transition={shouldAnimate ? { type: "spring", stiffness: 120, damping: 20 } : { duration: 0 }}
      className={`space-y-1.5 rounded-xl border p-3 transition-colors ${
        isLeader
          ? "border-indigo-300 bg-indigo-50/60"
          : "border-slate-200 bg-white"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="truncate font-semibold text-slate-900">{label}</span>
          {isLeader && (
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-700 px-2 py-0.5 text-[11px] font-semibold text-white">
              <Crown className="h-3 w-3" aria-hidden="true" />
              {isTied ? "Tied for first" : "Leading"}
            </span>
          )}
          {isViewerChoice && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-900">
              <Check className="h-3 w-3" aria-hidden="true" />
              Your vote
            </span>
          )}
        </div>

        <span className="shrink-0 font-mono text-xs font-semibold text-slate-700 tabular-nums">
          <AnimatedNumber value={count} animate={animate} /> ({percent}%)
        </span>
      </div>

      <div
        role="meter"
        aria-label={label}
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuetext={`${count} votes, ${percent}%`}
        className="h-3 w-full overflow-hidden rounded-full bg-slate-200"
      >
        <motion.div
          className={`h-full rounded-full ${isLeader ? "bg-indigo-700" : "bg-slate-600"}`}
          initial={false}
          animate={{ width: `${percent}%` }}
          transition={
            shouldAnimate
              ? { type: "spring", stiffness: 120, damping: 20 }
              : { duration: 0 }
          }
        />
      </div>
    </motion.div>
  );
});

export function ResultsBars({
  snapshot,
  viewerChoice = [],
  animate = true,
}: ResultsBarsProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const [sortByVotes, setSortByVotes] = React.useState(snapshot.status === "CLOSED");
  const [announcement, setAnnouncement] = React.useState("");
  const lastAnnouncedAtRef = React.useRef<number>(0);

  React.useEffect(() => {
    if (snapshot.status === "CLOSED") {
      setSortByVotes(true);
    }
  }, [snapshot.status]);

  const percentages = React.useMemo(
    () => computeLargestRemainderPercentages(snapshot.options),
    [snapshot.options],
  );

  const maxCount = React.useMemo(
    () => Math.max(0, ...snapshot.options.map((o) => o.count)),
    [snapshot.options],
  );

  const leaderCount = React.useMemo(
    () =>
      maxCount > 0 ? snapshot.options.filter((o) => o.count === maxCount).length : 0,
    [snapshot.options, maxCount],
  );

  const orderedOptions = React.useMemo(() => {
    if (!sortByVotes) return snapshot.options;
    return [...snapshot.options].sort((a, b) => b.count - a.count);
  }, [snapshot.options, sortByVotes]);

  // Polite aria-live announcements throttled to at most once every 5 seconds
  React.useEffect(() => {
    const now = Date.now();
    if (now - lastAnnouncedAtRef.current < 5_000 && lastAnnouncedAtRef.current !== 0) {
      return;
    }
    lastAnnouncedAtRef.current = now;

    if (snapshot.totalVotes === 0) {
      setAnnouncement("0 votes. Be the first to vote.");
      return;
    }

    const leaders = snapshot.options.filter((o) => o.count === maxCount);
    const firstLeader = leaders[0];
    if (!firstLeader) return;
    const pct = percentages.get(firstLeader.id) ?? 0;

    if (leaders.length > 1) {
      setAnnouncement(
        `${snapshot.totalVotes} votes, ${leaders.map((l) => l.label).join(" and ")} tied for first with ${pct}%`,
      );
    } else {
      setAnnouncement(
        `${snapshot.totalVotes} votes, ${firstLeader.label} leading with ${pct}%`,
      );
    }
  }, [snapshot.totalVotes, snapshot.options, maxCount, percentages]);

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Results</h2>
          <p className="text-sm font-medium text-slate-600 tabular-nums">
            <AnimatedNumber value={snapshot.totalVotes} animate={animate} />{" "}
            {snapshot.totalVotes === 1 ? "vote" : "votes"}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setSortByVotes((prev) => !prev)}
          aria-pressed={sortByVotes}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 cursor-pointer"
        >
          <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{sortByVotes ? "Sort by votes" : "Original order"}</span>
        </button>
      </div>

      {snapshot.totalVotes === 0 && (
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs font-medium text-slate-600">
          Be the first to vote
        </p>
      )}

      <div className="space-y-2.5">
        {orderedOptions.map((opt) => {
          const isLeader = maxCount > 0 && opt.count === maxCount;
          const isTied = isLeader && leaderCount > 1;
          const percent = percentages.get(opt.id) ?? 0;

          return (
            <ResultBarRow
              key={opt.id}
              id={opt.id}
              label={opt.label}
              count={opt.count}
              percent={percent}
              isLeader={isLeader}
              isTied={isTied}
              isViewerChoice={viewerChoice.includes(opt.id)}
              animate={animate}
              reducedMotion={reducedMotion}
            />
          );
        })}
      </div>

      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
    </section>
  );
}
