"use client";

import * as React from "react";
import type { ResultsSnapshot } from "@/contracts";
import { ResultsBars } from "@/modules/votes/components/ResultsBars";

const INITIAL_OPTIONS = Array.from({ length: 10 }, (_, idx) => ({
  id: `cm3x9a1b2000${idx}abc123def456`,
  label: `Option ${idx + 1}`,
  count: 0,
  percent: 0,
}));

function makeSnapshot(options: ResultsSnapshot["options"], version: number): ResultsSnapshot {
  const totalVotes = options.reduce((sum, o) => sum + o.count, 0);
  return {
    pollId: "cm3x9a1b20000abc123def456",
    status: "OPEN",
    totalVotes,
    options,
    updatedAt: new Date().toISOString(),
    version,
  };
}

export default function DevResultsPage() {
  const [snapshot, setSnapshot] = React.useState<ResultsSnapshot>(() =>
    makeSnapshot(INITIAL_OPTIONS, 1),
  );
  const [simulating, setSimulating] = React.useState(false);

  React.useEffect(() => {
    if (!simulating) return;
    const interval = setInterval(() => {
      setSnapshot((prev) => {
        const nextOptions = prev.options.map((opt, idx) => ({
          ...opt,
          count: opt.count + (Math.random() > 0.4 ? (idx % 3) + 1 : 0),
        }));
        return makeSnapshot(nextOptions, prev.version + 1);
      });
    }, 250);
    return () => clearInterval(interval);
  }, [simulating]);

  return (
    <main className="mx-auto min-h-screen max-w-3xl space-y-6 px-4 py-10">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">ResultsBars Dev Harness</h1>
          <p className="text-sm text-slate-600">
            10-option stress test at 4 updates/sec with largest-remainder rounding.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSimulating((s) => !s)}
            className="rounded-lg bg-indigo-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-800 cursor-pointer"
          >
            {simulating ? "Stop simulation" : "Simulate votes"}
          </button>
          <button
            type="button"
            onClick={() => {
              setSimulating(false);
              const tied = INITIAL_OPTIONS.map((o, i) => ({
                ...o,
                count: i < 2 ? 25 : 5,
              }));
              setSnapshot(makeSnapshot(tied, snapshot.version + 1));
            }}
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
          >
            Trigger tie
          </button>
          <button
            type="button"
            onClick={() => {
              setSimulating(false);
              setSnapshot(makeSnapshot(INITIAL_OPTIONS, snapshot.version + 1));
            }}
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
          >
            Reset to zero
          </button>
        </div>
      </header>

      <ResultsBars
        snapshot={snapshot}
        viewerChoice={[INITIAL_OPTIONS[0]?.id ?? ""]}
        animate={true}
      />
    </main>
  );
}
