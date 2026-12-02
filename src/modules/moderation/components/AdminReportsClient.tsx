"use client";

import * as React from "react";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";

export interface AdminReportRow {
  id: string;
  pollId: string;
  reason: string;
  note: string | null;
  status: "OPEN" | "REVIEWED" | "ACTIONED";
  createdAt: string;
  poll: {
    id: string;
    code: string;
    question: string;
    status: string;
    underReview: boolean;
    isBlocked: boolean;
    ownerId: string | null;
    totalVotes: number;
  };
}

export function AdminReportsClient({
  initialReports,
}: {
  initialReports: AdminReportRow[];
}) {
  const [reports, setReports] = React.useState<AdminReportRow[]>(initialReports);
  const [filter, setFilter] = React.useState<"ALL" | "OPEN" | "REVIEWED" | "ACTIONED">("ALL");
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const visible = React.useMemo(
    () => (filter === "ALL" ? reports : reports.filter((r) => r.status === filter)),
    [filter, reports],
  );

  async function runAction(
    reportId: string,
    action: "DISMISS" | "HIDE_POLL" | "BAN_CREATOR",
  ) {
    setBusyId(reportId);
    try {
      const res = await fetch(`/api/v1/admin/reports/${reportId}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          data: { id: string; status: "REVIEWED" | "ACTIONED" };
        };
        setReports((prev) =>
          prev.map((r) =>
            r.id === reportId
              ? {
                  ...r,
                  status: json.data.status,
                  poll: {
                    ...r.poll,
                    isBlocked: action !== "DISMISS" ? true : r.poll.isBlocked,
                  },
                }
              : r,
          ),
        );
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-5 w-5 text-red-700" aria-hidden="true" />
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Moderation Reports Queue
          </h1>
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter reports">
          {(["ALL", "OPEN", "REVIEWED", "ACTIONED"] as const).map((status) => (
            <button
              key={status}
              type="button"
              aria-pressed={filter === status}
              onClick={() => setFilter(status)}
              className={`rounded-full px-3 py-1 text-xs font-semibold cursor-pointer ${
                filter === status
                  ? "bg-indigo-700 text-white"
                  : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              }`}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <p className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          No reports matching this filter.
        </p>
      ) : (
        <ul className="space-y-3">
          {visible.map((r) => (
            <li
              key={r.id}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded-full bg-red-100 px-2 py-0.5 font-bold text-red-900">
                      {r.reason}
                    </span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                      {r.status}
                    </span>
                    {r.poll.underReview && (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">
                        Under Review
                      </span>
                    )}
                    {r.poll.isBlocked && (
                      <span className="rounded-full bg-slate-900 px-2 py-0.5 font-semibold text-white">
                        Blocked
                      </span>
                    )}
                  </div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    {r.poll.question}
                  </h2>
                  {r.note && (
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Note: {r.note}
                    </p>
                  )}
                </div>

                <Link
                  href={`/p/${r.poll.code}`}
                  className="text-xs font-semibold text-indigo-700 hover:underline"
                >
                  Preview poll ({r.poll.code})
                </Link>
              </div>

              <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                <button
                  type="button"
                  disabled={busyId === r.id}
                  onClick={() => void runAction(r.id, "DISMISS")}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                >
                  Dismiss
                </button>
                <button
                  type="button"
                  disabled={busyId === r.id}
                  onClick={() => void runAction(r.id, "HIDE_POLL")}
                  className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50 cursor-pointer"
                >
                  Hide poll
                </button>
                <button
                  type="button"
                  disabled={busyId === r.id}
                  onClick={() => void runAction(r.id, "BAN_CREATOR")}
                  className="rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50 cursor-pointer"
                >
                  Ban creator
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
