"use client";

import * as React from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  ArrowUpDown,
  Award,
  Check,
  ChevronLeft,
  ChevronRight,
  Crown,
  HelpCircle,
} from "lucide-react";
import type { PollType, ResultsSnapshot } from "@/contracts";
import { computeLargestRemainderPercentages } from "@/modules/votes/rounding";

export type ResultsBarsSize = "default" | "presenter";
export type PresenterStageTheme = "dark" | "light" | "high-contrast";

export interface ResultsBarsProps {
  snapshot: ResultsSnapshot;
  pollType?: PollType;
  viewerChoice?: string[];
  animate?: boolean;
  size?: ResultsBarsSize;
  stageTheme?: PresenterStageTheme;
  externalSortByVotes?: boolean;
  onSortChange?: (sortByVotes: boolean) => void;
  revealKey?: number;
  hideHeader?: boolean;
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
  isEliminated?: boolean;
  eliminatedInRound?: number;
  isViewerChoice: boolean;
  animate: boolean;
  reducedMotion: boolean;
  isPresenter: boolean;
  isDense: boolean;
  stageTheme: PresenterStageTheme;
  zeroMask: boolean;
}

const STAGE_ROW_STYLES: Record<
  PresenterStageTheme,
  {
    base: string;
    leader: string;
    eliminated: string;
    label: string;
    count: string;
    track: string;
    bar: string;
    leaderBar: string;
  }
> = {
  dark: {
    base: "border-slate-800 bg-slate-900/90",
    leader: "border-indigo-400 bg-indigo-950/60",
    eliminated: "border-slate-800 bg-slate-900/40 opacity-60",
    label: "text-white",
    count: "text-slate-200",
    track: "bg-slate-800",
    bar: "bg-slate-400",
    leaderBar: "bg-indigo-500",
  },
  light: {
    base: "border-slate-200 bg-white",
    leader: "border-indigo-500 bg-indigo-50",
    eliminated: "border-slate-200 bg-slate-50 opacity-60",
    label: "text-slate-950",
    count: "text-slate-800",
    track: "bg-slate-200",
    bar: "bg-slate-600",
    leaderBar: "bg-indigo-700",
  },
  "high-contrast": {
    base: "border-white/70 bg-black",
    leader: "border-amber-300 bg-black ring-2 ring-amber-300",
    eliminated: "border-white/30 bg-black opacity-60",
    label: "text-white",
    count: "text-amber-200",
    track: "bg-neutral-800",
    bar: "bg-white",
    leaderBar: "bg-amber-300",
  },
};

const ResultBarRow = React.memo(function ResultBarRow({
  label,
  count,
  percent,
  isLeader,
  isTied,
  isEliminated = false,
  eliminatedInRound,
  isViewerChoice,
  animate,
  reducedMotion,
  isPresenter,
  isDense,
  stageTheme,
  zeroMask,
}: ResultBarRowProps) {
  const shouldAnimate = animate && !reducedMotion;
  const effectivePercent = zeroMask ? 0 : Math.min(100, Math.max(0, percent));
  const effectiveCount = zeroMask ? 0 : count;

  if (isPresenter) {
    const palette = STAGE_ROW_STYLES[stageTheme];
    const rowTone = isEliminated
      ? palette.eliminated
      : isLeader
        ? palette.leader
        : palette.base;

    return (
      <motion.div
        layout={shouldAnimate}
        transition={shouldAnimate ? { type: "spring", stiffness: 120, damping: 20 } : { duration: 0 }}
        className={`rounded-xl border transition-colors ${
          isDense ? "space-y-0.5 px-3 py-1.5" : "space-y-2 px-4 py-3"
        } ${rowTone}`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className={`truncate font-bold leading-tight ${palette.label} ${
                isDense
                  ? "text-[clamp(0.9rem,1.25vw,1.25rem)]"
                  : "text-[clamp(1.05rem,1.65vw,1.6rem)]"
              }`}
            >
              {label}
            </span>
            {isLeader && !isEliminated && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-indigo-600 px-2.5 py-0.5 text-xs font-bold text-white">
                <Crown className="h-3.5 w-3.5" aria-hidden="true" />
                {isTied ? "Tied for first" : "Leading"}
              </span>
            )}
          </div>

          <span
            className={`shrink-0 font-mono font-bold tabular-nums ${palette.count} ${
              isDense
                ? "text-[clamp(0.85rem,1.15vw,1.15rem)]"
                : "text-[clamp(1rem,1.45vw,1.4rem)]"
            }`}
          >
            <AnimatedNumber value={effectiveCount} animate={animate} /> ({zeroMask ? 0 : percent}%)
          </span>
        </div>

        <div
          role="meter"
          aria-label={label}
          aria-valuenow={zeroMask ? 0 : percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuetext={`${effectiveCount} votes, ${zeroMask ? 0 : percent}%`}
          className={`w-full overflow-hidden rounded-full ${isDense ? "h-2.5" : "h-3.5"} ${palette.track}`}
        >
          <motion.div
            className={`h-full rounded-full ${
              isEliminated ? "bg-slate-500" : isLeader ? palette.leaderBar : palette.bar
            }`}
            initial={false}
            animate={{ width: `${effectivePercent}%` }}
            transition={
              shouldAnimate
                ? { type: "spring", stiffness: 120, damping: 20 }
                : { duration: 0 }
            }
          />
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      layout={shouldAnimate}
      transition={shouldAnimate ? { type: "spring", stiffness: 120, damping: 20 } : { duration: 0 }}
      className={`space-y-1.5 rounded-xl border p-3 transition-colors ${
        isEliminated
          ? "border-slate-200 bg-slate-50 opacity-65 dark:border-slate-800 dark:bg-slate-900/50"
          : isLeader
            ? "border-indigo-300 bg-indigo-50/60 dark:border-indigo-700 dark:bg-indigo-950/30"
            : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
            {label}
          </span>
          {isLeader && !isEliminated && (
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-700 px-2 py-0.5 text-[11px] font-semibold text-white">
              <Crown className="h-3 w-3" aria-hidden="true" />
              {isTied ? "Tied for first" : "Leading"}
            </span>
          )}
          {isEliminated && eliminatedInRound !== undefined && (
            <span className="inline-flex items-center rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              Eliminated R{eliminatedInRound}
            </span>
          )}
          {isViewerChoice && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-900">
              <Check className="h-3 w-3" aria-hidden="true" />
              Your vote
            </span>
          )}
        </div>

        <span className="shrink-0 font-mono text-xs font-semibold text-slate-700 tabular-nums dark:text-slate-300">
          <AnimatedNumber value={effectiveCount} animate={animate} /> ({zeroMask ? 0 : percent}%)
        </span>
      </div>

      <div
        role="meter"
        aria-label={label}
        aria-valuenow={zeroMask ? 0 : percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuetext={`${effectiveCount} votes, ${zeroMask ? 0 : percent}%`}
        className="h-3 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
      >
        <motion.div
          className={`h-full rounded-full ${
            isEliminated ? "bg-slate-400" : isLeader ? "bg-indigo-700" : "bg-slate-600"
          }`}
          initial={false}
          animate={{ width: `${effectivePercent}%` }}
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
  pollType,
  viewerChoice = [],
  animate = true,
  size = "default",
  stageTheme = "dark",
  externalSortByVotes,
  onSortChange,
  revealKey = 0,
  hideHeader = false,
}: ResultsBarsProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const isPresenter = size === "presenter";
  const effectiveType = pollType ?? snapshot.pollType ?? "SINGLE";
  const rankedRounds = snapshot.rankedRounds;
  const hasRankedRounds = effectiveType === "RANKED" && Boolean(rankedRounds && rankedRounds.length > 0);

  const [internalSortByVotes, setInternalSortByVotes] = React.useState(
    snapshot.status === "CLOSED",
  );
  const sortByVotes = externalSortByVotes ?? internalSortByVotes;
  const [selectedRoundIdx, setSelectedRoundIdx] = React.useState<number | null>(null);
  const [explainerOpen, setExplainerOpen] = React.useState(false);
  const [announcement, setAnnouncement] = React.useState("");
  const [zeroMask, setZeroMask] = React.useState(false);
  const lastAnnouncedAtRef = React.useRef<number>(0);

  React.useEffect(() => {
    if (snapshot.status === "CLOSED") {
      setInternalSortByVotes(true);
    }
  }, [snapshot.status]);

  React.useEffect(() => {
    if (revealKey <= 0 || reducedMotion || !animate) {
      setZeroMask(false);
      return;
    }
    setZeroMask(true);
    const id = requestAnimationFrame(() => {
      setZeroMask(false);
    });
    return () => cancelAnimationFrame(id);
  }, [revealKey, reducedMotion, animate]);

  const activeRoundIdx = React.useMemo(() => {
    if (!rankedRounds || rankedRounds.length === 0) return 0;
    if (selectedRoundIdx === null) return rankedRounds.length - 1;
    return Math.min(Math.max(0, selectedRoundIdx), rankedRounds.length - 1);
  }, [rankedRounds, selectedRoundIdx]);

  const currentRound = hasRankedRounds && rankedRounds ? rankedRounds[activeRoundIdx] : undefined;

  // Map optionId -> round number in which it was eliminated (up through activeRoundIdx)
  const eliminatedRoundById = React.useMemo(() => {
    const map = new Map<string, number>();
    if (!rankedRounds) return map;
    for (let i = 0; i < activeRoundIdx; i++) {
      const r = rankedRounds[i];
      const elimId = r?.eliminated ?? r?.eliminatedOptionId;
      if (r && elimId) {
        map.set(elimId, r.round);
      }
    }
    return map;
  }, [rankedRounds, activeRoundIdx]);

  const activeDisplayOptions = React.useMemo(() => {
    if (!currentRound) {
      return snapshot.options;
    }
    return snapshot.options.map((opt) => ({
      ...opt,
      count: currentRound.counts[opt.id] ?? 0,
    }));
  }, [snapshot.options, currentRound]);

  const percentages = React.useMemo(() => {
    if (effectiveType === "MULTIPLE" && !currentRound) {
      const map = new Map<string, number>();
      for (const opt of activeDisplayOptions) {
        const share =
          snapshot.totalVotes > 0
            ? Math.min(100, Math.round((opt.count / snapshot.totalVotes) * 1000) / 10)
            : 0;
        map.set(opt.id, share);
      }
      return map;
    }
    return computeLargestRemainderPercentages(activeDisplayOptions);
  }, [activeDisplayOptions, currentRound, effectiveType, snapshot.totalVotes]);

  const maxCount = React.useMemo(
    () => Math.max(0, ...activeDisplayOptions.map((o) => o.count)),
    [activeDisplayOptions],
  );

  const leaderCount = React.useMemo(
    () =>
      maxCount > 0 ? activeDisplayOptions.filter((o) => o.count === maxCount).length : 0,
    [activeDisplayOptions, maxCount],
  );

  const orderedOptions = React.useMemo(() => {
    if (!sortByVotes) return activeDisplayOptions;
    return [...activeDisplayOptions].sort((a, b) => b.count - a.count);
  }, [activeDisplayOptions, sortByVotes]);

  const finalWinnerId =
    currentRound?.winnerOptionId ??
    snapshot.winnerOptionId ??
    rankedRounds?.[rankedRounds.length - 1]?.winnerOptionId ??
    null;

  const winnerOption = React.useMemo(
    () =>
      finalWinnerId ? snapshot.options.find((o) => o.id === finalWinnerId) ?? null : null,
    [finalWinnerId, snapshot.options],
  );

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

    const leaders = activeDisplayOptions.filter((o) => o.count === maxCount);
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
  }, [snapshot.totalVotes, activeDisplayOptions, maxCount, percentages]);

  const eliminatedThisRoundId = currentRound?.eliminated ?? currentRound?.eliminatedOptionId ?? null;
  const eliminatedThisRoundLabel = eliminatedThisRoundId
    ? snapshot.options.find((o) => o.id === eliminatedThisRoundId)?.label
    : null;

  const isDense = isPresenter && orderedOptions.length >= 7;
  const containerClass = isPresenter
    ? isDense
      ? "space-y-1.5"
      : "space-y-2.5"
    : "space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 sm:p-6";

  const handleToggleSort = () => {
    const next = !sortByVotes;
    setInternalSortByVotes(next);
    onSortChange?.(next);
  };

  return (
    <section className={containerClass}>
      {!hideHeader && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">Results</h2>
              {effectiveType === "MULTIPLE" && (
                <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200">
                  Percent of voters
                </span>
              )}
            </div>
            <p className="text-sm font-medium text-slate-600 tabular-nums dark:text-slate-400">
              <AnimatedNumber value={snapshot.totalVotes} animate={animate} />{" "}
              {snapshot.totalVotes === 1 ? "vote" : "votes"}
              {effectiveType === "MULTIPLE" && " · Share of voters who selected each option"}
            </p>
          </div>

          <button
            type="button"
            onClick={handleToggleSort}
            aria-pressed={sortByVotes}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 cursor-pointer dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{sortByVotes ? "Sort by votes" : "Original order"}</span>
          </button>
        </div>
      )}

      {/* IRV round-by-round scrubber & winner banner */}
      {hasRankedRounds && rankedRounds && currentRound && (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Previous round"
                disabled={activeRoundIdx <= 0}
                onClick={() => setSelectedRoundIdx(Math.max(0, activeRoundIdx - 1))}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="text-xs font-bold text-slate-900 tabular-nums dark:text-slate-100">
                Round {activeRoundIdx + 1} of {rankedRounds.length}
              </span>
              <button
                type="button"
                aria-label="Next round"
                disabled={activeRoundIdx >= rankedRounds.length - 1}
                onClick={() =>
                  setSelectedRoundIdx(Math.min(rankedRounds.length - 1, activeRoundIdx + 1))
                }
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {rankedRounds.map((r, idx) => (
                <button
                  key={r.round}
                  type="button"
                  onClick={() => setSelectedRoundIdx(idx)}
                  aria-current={idx === activeRoundIdx ? "step" : undefined}
                  className={`rounded-md px-2 py-0.5 font-mono text-xs font-semibold cursor-pointer ${
                    idx === activeRoundIdx
                      ? "bg-indigo-700 text-white"
                      : "bg-white text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
                  }`}
                >
                  R{r.round}
                </button>
              ))}

              <button
                type="button"
                onClick={() => setExplainerOpen((v) => !v)}
                aria-expanded={explainerOpen}
                className="ml-1 inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 cursor-pointer dark:text-indigo-300"
              >
                <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>How it works</span>
              </button>
            </div>
          </div>

          {explainerOpen && (
            <div
              role="note"
              className="rounded-lg border border-indigo-200 bg-white p-3 text-xs text-slate-700 dark:border-indigo-900 dark:bg-slate-900 dark:text-slate-300"
            >
              In instant-runoff voting, voters rank preferences. If no option wins more than 50%
              of active first-choice votes, the option with the fewest votes is eliminated and its
              ballots transfer to each voter’s next ranked option.
            </div>
          )}

          {winnerOption && currentRound.winnerOptionId === winnerOption.id && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-100"
            >
              <Award className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
              <span>Winner: {winnerOption.label} (majority in Round {currentRound.round})</span>
            </div>
          )}

          {(eliminatedThisRoundLabel || (currentRound.exhausted ?? 0) > 0) && (
            <div className="flex flex-wrap gap-3 text-xs text-slate-600 dark:text-slate-400">
              {eliminatedThisRoundLabel && (
                <span>
                  Eliminated this round:{" "}
                  <strong className="font-semibold text-slate-800 dark:text-slate-200">
                    {eliminatedThisRoundLabel}
                  </strong>
                </span>
              )}
              {(currentRound.exhausted ?? 0) > 0 && (
                <span className="tabular-nums">
                  Exhausted ballots: {currentRound.exhausted}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {snapshot.totalVotes === 0 && (
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          Be the first to vote
        </p>
      )}

      <div className={isDense ? "space-y-1" : "space-y-2.5"}>
        {orderedOptions.map((opt) => {
          const eliminatedInRound = eliminatedRoundById.get(opt.id);
          const isEliminated = eliminatedInRound !== undefined;
          const isLeader = !isEliminated && maxCount > 0 && opt.count === maxCount;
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
              isEliminated={isEliminated}
              eliminatedInRound={eliminatedInRound}
              isViewerChoice={viewerChoice.includes(opt.id)}
              animate={animate}
              reducedMotion={reducedMotion}
              isPresenter={isPresenter}
              isDense={isDense}
              stageTheme={stageTheme}
              zeroMask={zeroMask}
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
