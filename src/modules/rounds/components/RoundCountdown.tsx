"use client";

import * as React from "react";

export interface RoundCountdownProps {
  startsAt: string;
  endsAt: string;
  serverNow?: string;
  answeredCount?: number;
}

const RADIUS = 26;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/**
 * Synchronised circular SVG countdown using server clock skew so all connected
 * devices display the exact remaining seconds.
 */
export function RoundCountdown({
  startsAt,
  endsAt,
  serverNow,
  answeredCount,
}: RoundCountdownProps) {
  const skewMs = React.useMemo(
    () => (serverNow ? new Date(serverNow).getTime() - Date.now() : 0),
    [serverNow],
  );

  const startMs = new Date(startsAt).getTime();
  const endMs = new Date(endsAt).getTime();
  const totalMs = Math.max(1000, endMs - startMs);

  const [remainingMs, setRemainingMs] = React.useState<number>(() =>
    Math.max(0, endMs - (Date.now() + skewMs)),
  );

  React.useEffect(() => {
    const update = () => {
      setRemainingMs(Math.max(0, endMs - (Date.now() + skewMs)));
    };
    update();
    const id = setInterval(update, 100);
    return () => clearInterval(id);
  }, [endMs, skewMs]);

  const progress = Math.min(1, Math.max(0, remainingMs / totalMs));
  const strokeDashoffset = CIRCUMFERENCE * (1 - progress);
  const secondsLeft = Math.ceil(remainingMs / 1000);

  return (
    <div
      role="timer"
      aria-label={`${secondsLeft} seconds remaining in round`}
      className="flex items-center gap-4 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 dark:border-indigo-900 dark:bg-indigo-950/40"
    >
      <div className="relative h-16 w-16 shrink-0">
        <svg viewBox="0 0 64 64" className="h-full w-full -rotate-90">
          <circle
            cx="32"
            cy="32"
            r={RADIUS}
            fill="none"
            stroke="currentColor"
            strokeWidth="5"
            className="text-indigo-200 dark:text-indigo-900"
          />
          <circle
            cx="32"
            cy="32"
            r={RADIUS}
            fill="none"
            stroke="currentColor"
            strokeWidth="5"
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={strokeDashoffset}
            strokeLinecap="round"
            className={`transition-all duration-100 ${
              secondsLeft <= 5 ? "text-red-600" : "text-indigo-700 dark:text-indigo-400"
            }`}
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center font-mono text-base font-extrabold tabular-nums text-indigo-950 dark:text-indigo-100">
          {secondsLeft}s
        </span>
      </div>

      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold text-indigo-950 dark:text-indigo-100">
          {secondsLeft > 0 ? "Round active — submit your answer!" : "Revealing results…"}
        </p>
        {answeredCount !== undefined && (
          <p className="text-xs font-semibold text-indigo-800 tabular-nums dark:text-indigo-300">
            {answeredCount} {answeredCount === 1 ? "person" : "people"} answered
          </p>
        )}
      </div>
    </div>
  );
}
