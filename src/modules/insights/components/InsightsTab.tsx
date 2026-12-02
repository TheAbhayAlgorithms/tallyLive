"use client";

import * as React from "react";
import { RefreshCw, Sparkles, Table2 } from "lucide-react";
import type { InsightsGranularity, PollInsightsPayload } from "@/modules/insights/service";

export interface InsightsTabProps {
  code: string;
  adminHeaders: () => Record<string, string>;
}

type RangePreset = "all" | "24h" | "1h";

export function InsightsTab({ code, adminHeaders }: InsightsTabProps) {
  const [granularity, setGranularity] = React.useState<InsightsGranularity>("hour");
  const [range, setRange] = React.useState<RangePreset>("all");
  const [showTable, setShowTable] = React.useState(false);
  const [data, setData] = React.useState<PollInsightsPayload | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const loadInsights = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ granularity });
      const now = Date.now();
      if (range === "1h") {
        params.set("from", new Date(now - 3600_000).toISOString());
      } else if (range === "24h") {
        params.set("from", new Date(now - 86400_000).toISOString());
      }

      const res = await fetch(
        `/api/v1/polls/${code}/insights?${params.toString()}`,
        {
          headers: adminHeaders(),
          cache: "no-store",
        },
      );
      if (!res.ok) {
        setError("Could not load insights");
        return;
      }
      const json = (await res.json()) as { data: PollInsightsPayload };
      setData(json.data);
    } finally {
      setLoading(false);
    }
  }, [adminHeaders, code, granularity, range]);

  React.useEffect(() => {
    void loadInsights();
  }, [loadInsights]);

  if (loading && !data) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <p className="text-sm text-slate-500">Loading poll insights…</p>
      </section>
    );
  }

  if (error && !data) {
    return (
      <section className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-900">
        {error}
      </section>
    );
  }

  if (!data) return null;

  const peak = data.peaks[0];
  const topSource = data.sources[0];
  const maxSeriesVotes = Math.max(1, ...data.timeseries.map((p) => p.votes));

  return (
    <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
          Poll Insights
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Time range"
            value={range}
            onChange={(e) => setRange(e.target.value as RangePreset)}
            className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="all">Since start</option>
            <option value="24h">Last 24h</option>
            <option value="1h">Last hour</option>
          </select>

          <select
            aria-label="Granularity"
            value={granularity}
            onChange={(e) => setGranularity(e.target.value as InsightsGranularity)}
            className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="minute">Per minute</option>
            <option value="hour">Per hour</option>
            <option value="day">Per day</option>
          </select>

          <button
            type="button"
            onClick={() => setShowTable((prev) => !prev)}
            aria-pressed={showTable}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{showTable ? "Chart view" : "Table view"}</span>
          </button>

          <button
            type="button"
            onClick={() => void loadInsights()}
            aria-label="Refresh insights"
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* KPI Tiles */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
          <div className="text-xs font-semibold uppercase text-slate-500">Votes</div>
          <div className="mt-1 text-2xl font-extrabold tabular-nums">{data.totals.votes}</div>
        </div>
        <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
          <div className="text-xs font-semibold uppercase text-slate-500">Unique viewers</div>
          <div className="mt-1 text-2xl font-extrabold tabular-nums">
            {data.totals.uniqueViewers}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
          <div className="text-xs font-semibold uppercase text-slate-500">Conversion</div>
          <div className="mt-1 text-2xl font-extrabold tabular-nums">
            {Math.round(data.totals.conversionRate * 100)}%
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
          <div className="text-xs font-semibold uppercase text-slate-500">Peak minute</div>
          <div className="mt-1 text-2xl font-extrabold tabular-nums">
            {peak ? `${peak.votesPerMinute}/m` : "—"}
          </div>
        </div>
      </div>

      {data.totals.votes < 5 ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center dark:border-slate-800 dark:bg-slate-950">
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
            Not enough data yet
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Detailed time-series and breakdown charts appear once this poll reaches at least 5 votes.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {peak && (
            <div className="flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-2.5 text-xs font-semibold text-indigo-950 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-100">
              <Sparkles className="h-4 w-4 shrink-0 text-indigo-700 dark:text-indigo-400" aria-hidden="true" />
              <span>
                Best moment: {peak.votesPerMinute} votes arrived around{" "}
                {new Date(peak.t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                {topSource ? ` (top source: ${topSource.source})` : ""}.
              </span>
            </div>
          )}

          {/* Time-series chart or accessible table */}
          {showTable ? (
            <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 font-semibold uppercase text-slate-600 dark:bg-slate-950 dark:text-slate-400">
                  <tr>
                    <th className="px-3 py-2">Bucket</th>
                    <th className="px-3 py-2 text-right">Votes</th>
                    <th className="px-3 py-2 text-right">Cumulative</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {data.timeseries.map((pt) => (
                    <tr key={pt.t}>
                      <td className="px-3 py-2">{new Date(pt.t).toLocaleString()}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{pt.votes}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {pt.cumulative}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="space-y-2 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Votes over time
              </h3>
              <div className="flex h-36 items-end gap-1.5 pt-4">
                {data.timeseries.map((pt) => {
                  const pct = Math.max(6, Math.round((pt.votes / maxSeriesVotes) * 100));
                  return (
                    <div
                      key={pt.t}
                      className="flex flex-1 flex-col items-center gap-1"
                      title={`${new Date(pt.t).toLocaleTimeString()}: ${pt.votes} votes (cumulative ${pt.cumulative})`}
                    >
                      <div
                        className="w-full max-w-[32px] rounded-t-md bg-indigo-600"
                        style={{ height: `${pct}%` }}
                      />
                      <span className="text-[10px] tabular-nums text-slate-500">
                        {pt.votes}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Breakdowns: Devices, Sources, Countries */}
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <h3 className="text-xs font-bold uppercase text-slate-500">Devices</h3>
              <ul className="space-y-1.5 text-xs">
                {data.devices.map((d) => (
                  <li key={d.device} className="flex justify-between">
                    <span className="capitalize">{d.device}</span>
                    <span className="font-mono font-bold tabular-nums">{d.count}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-2 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <h3 className="text-xs font-bold uppercase text-slate-500">Sources</h3>
              <ul className="space-y-1.5 text-xs">
                {data.sources.map((s) => (
                  <li key={s.source} className="flex justify-between">
                    <span className="capitalize">{s.source}</span>
                    <span className="font-mono font-bold tabular-nums">{s.count}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-2 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <h3 className="text-xs font-bold uppercase text-slate-500">Countries</h3>
              <ul className="space-y-1.5 text-xs">
                {data.countries.map((c) => (
                  <li key={c.code} className="flex justify-between">
                    <span>{c.code}</span>
                    <span className="font-mono font-bold tabular-nums">{c.votes}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
