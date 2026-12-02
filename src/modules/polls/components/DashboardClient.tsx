"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  Clock,
  Copy,
  CopyPlus,
  ExternalLink,
  Lock,
  PlusCircle,
  RotateCcw,
  Search,
  Settings,
  Trash2,
} from "lucide-react";
import type {
  DashboardSort,
  DashboardStatusFilter,
  PollAdmin,
  PollPublic,
  PollStatus,
} from "@/contracts";

interface DashboardSummary {
  totalPolls: number;
  totalVotesThisWeek: number;
  livePollsNow: number;
}

interface DashboardPageData {
  data: PollAdmin[];
  meta: {
    nextCursor: string | null;
    limit: number;
    summary: DashboardSummary;
  };
}

interface StoredDevicePoll {
  code: string;
  adminUrl: string;
  adminKey: string | null;
}

interface DevicePollRow {
  code: string;
  id: string;
  question: string;
  type: string;
  status: PollStatus;
  totalVotes: number | null;
  closesAt: string | null;
  adminKey: string | null;
  adminUrl: string;
}

interface UndoItem {
  id: string;
  code: string;
  question: string;
  adminKey: string | null;
  expiresAt: number;
}

const STATUS_TABS: Array<{ value: DashboardStatusFilter; label: string }> = [
  { value: "ALL", label: "All" },
  { value: "LIVE", label: "Live" },
  { value: "SCHEDULED", label: "Scheduled" },
  { value: "CLOSED", label: "Closed" },
  { value: "TRASH", label: "Trash (30d)" },
];

const SORT_OPTIONS: Array<{ value: DashboardSort; label: string }> = [
  { value: "newest", label: "Newest" },
  { value: "most_votes", label: "Most votes" },
  { value: "closing_soon", label: "Closing soon" },
];

function formatRelativeClose(closesAt: string | null, status: PollStatus): string {
  if (status === "CLOSED") return "Closed";
  if (!closesAt) return "No expiry";
  const diffMs = new Date(closesAt).getTime() - Date.now();
  if (diffMs <= 0) return "Closing";
  const mins = Math.ceil(diffMs / 60_000);
  if (mins < 60) return `Closes in ${mins}m`;
  const hours = Math.ceil(mins / 60);
  if (hours < 48) return `Closes in ${hours}h`;
  const days = Math.ceil(hours / 24);
  return `Closes in ${days}d`;
}

function StatusBadge({ status }: { status: PollStatus }) {
  if (status === "CLOSED") {
    return (
      <span className="inline-flex items-center rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
        Closed
      </span>
    );
  }
  if (status === "DRAFT") {
    return (
      <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
        Scheduled
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200">
      <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400" aria-hidden="true" />
      Live
    </span>
  );
}

export function DashboardClient({
  isAuthenticated,
  userEmail,
  userName,
}: {
  isAuthenticated: boolean;
  userEmail?: string | null;
  userName?: string | null;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = React.useState<DashboardStatusFilter>("ALL");
  const [sort, setSort] = React.useState<DashboardSort>("newest");
  const [searchInput, setSearchInput] = React.useState("");
  const [debouncedQ, setDebouncedQ] = React.useState("");
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(() => new Set());
  const [copiedCode, setCopiedCode] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [undoQueue, setUndoQueue] = React.useState<UndoItem[]>([]);
  const [isOffline, setIsOffline] = React.useState(false);

  // Device-local polls for anonymous creators
  const [devicePolls, setDevicePolls] = React.useState<DevicePollRow[]>([]);
  const [deviceLoading, setDeviceLoading] = React.useState(!isAuthenticated);
  const [claimingDevicePolls, setClaimingDevicePolls] = React.useState(false);
  const [claimBannerCount, setClaimBannerCount] = React.useState(0);

  React.useEffect(() => {
    const updateOnline = () => setIsOffline(!navigator.onLine);
    updateOnline();
    window.addEventListener("online", updateOnline);
    window.addEventListener("offline", updateOnline);
    return () => {
      window.removeEventListener("online", updateOnline);
      window.removeEventListener("offline", updateOnline);
    };
  }, []);

  React.useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQ(searchInput.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Auto-expire undo toasts after 10 seconds
  React.useEffect(() => {
    if (undoQueue.length === 0) return;
    const interval = setInterval(() => {
      const now = Date.now();
      setUndoQueue((prev) => prev.filter((item) => item.expiresAt > now));
    }, 1000);
    return () => clearInterval(interval);
  }, [undoQueue.length]);

  const queryKey = ["dashboard-polls", statusFilter, debouncedQ, sort] as const;

  const pollsQuery = useInfiniteQuery<DashboardPageData>({
    queryKey,
    enabled: isAuthenticated,
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) => {
      const params = new URLSearchParams();
      params.set("status", statusFilter);
      params.set("sort", sort);
      params.set("limit", "20");
      if (debouncedQ) params.set("q", debouncedQ);
      if (typeof pageParam === "string" && pageParam.length > 0) {
        params.set("cursor", pageParam);
      }

      const res = await fetch(`/api/v1/polls?${params.toString()}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { detail?: string } | null;
        throw new Error(err?.detail ?? "Failed to load polls");
      }
      return (await res.json()) as DashboardPageData;
    },
    getNextPageParam: (lastPage) => lastPage.meta.nextCursor ?? undefined,
  });

  // Single multiplexed SSE stream for all open polls of the logged-in user
  React.useEffect(() => {
    if (!isAuthenticated || typeof EventSource === "undefined") return;

    const es = new EventSource("/api/v1/me/stream");

    const applyUpdate = (payload: { pollId?: string; totalVotes?: number; status?: PollStatus }) => {
      if (!payload.pollId) return;
      queryClient.setQueriesData<{
        pages: DashboardPageData[];
        pageParams: unknown[];
      }>({ queryKey: ["dashboard-polls"] }, (old) => {
        if (!old) return old;
        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            data: page.data.map((poll) => {
              if (poll.id !== payload.pollId) return poll;
              return {
                ...poll,
                ...(typeof payload.totalVotes === "number" ? { totalVotes: payload.totalVotes } : {}),
                ...(payload.status ? { status: payload.status } : {}),
              };
            }),
          })),
        };
      });
    };

    es.addEventListener("results", (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent<string>).data) as {
          pollId?: string;
          totalVotes?: number;
          status?: PollStatus;
        };
        applyUpdate(parsed);
      } catch {
        // Ignore malformed SSE payload
      }
    });

    es.addEventListener("status", (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent<string>).data) as {
          pollId?: string;
          status?: PollStatus;
        };
        applyUpdate(parsed);
      } catch {
        // Ignore malformed SSE payload
      }
    });

    return () => {
      es.close();
    };
  }, [isAuthenticated, queryClient]);

  // Read device-local created polls from localStorage
  const readStoredDevicePolls = React.useCallback((): StoredDevicePoll[] => {
    const items: StoredDevicePoll[] = [];
    try {
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (!key || !key.startsWith("pollpulse:created:")) continue;
        const raw = window.localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw) as Partial<StoredDevicePoll>;
        if (typeof parsed.code === "string" && parsed.code.length > 0) {
          items.push({
            code: parsed.code,
            adminKey: typeof parsed.adminKey === "string" ? parsed.adminKey : null,
            adminUrl:
              typeof parsed.adminUrl === "string"
                ? parsed.adminUrl
                : `/p/${parsed.code}/admin`,
          });
        }
      }
    } catch {
      // Ignore storage access errors
    }
    return items;
  }, []);

  const loadDevicePolls = React.useCallback(async () => {
    const stored = readStoredDevicePolls();
    if (isAuthenticated) {
      setClaimBannerCount(stored.filter((item) => Boolean(item.adminKey)).length);
      return;
    }

    setDeviceLoading(true);
    try {
      const results = await Promise.all(
        stored.map(async (item): Promise<DevicePollRow | null> => {
          try {
            const res = await fetch(`/api/v1/polls/${item.code}`, {
              headers: item.adminKey ? { "X-Admin-Key": item.adminKey } : undefined,
              cache: "no-store",
            });
            if (!res.ok) return null;
            const json = (await res.json()) as { data: PollPublic };
            return {
              code: json.data.code,
              id: json.data.id,
              question: json.data.question,
              type: json.data.type,
              status: json.data.status,
              totalVotes: json.data.totalVotes,
              closesAt: json.data.closesAt,
              adminKey: item.adminKey,
              adminUrl: item.adminKey
                ? `/p/${item.code}/admin#key=${item.adminKey}`
                : `/p/${item.code}/admin`,
            };
          } catch {
            return null;
          }
        }),
      );
      setDevicePolls(results.filter((r): r is DevicePollRow => r !== null));
    } finally {
      setDeviceLoading(false);
    }
  }, [isAuthenticated, readStoredDevicePolls]);

  React.useEffect(() => {
    void loadDevicePolls();
  }, [loadDevicePolls]);

  async function handleClaimDevicePolls() {
    const stored = readStoredDevicePolls().filter((item) => Boolean(item.adminKey));
    if (stored.length === 0) return;

    setClaimingDevicePolls(true);
    setActionError(null);
    try {
      const res = await fetch("/api/v1/me/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          polls: stored.map((s) => ({ code: s.code, adminKey: s.adminKey })),
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { detail?: string } | null;
        setActionError(err?.detail ?? "Failed to claim polls on this device");
        return;
      }
      setClaimBannerCount(0);
      await queryClient.invalidateQueries({ queryKey: ["dashboard-polls"] });
    } finally {
      setClaimingDevicePolls(false);
    }
  }

  async function handleCopyLink(code: string) {
    const shareUrl = `${window.location.origin}/p/${code}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode((curr) => (curr === code ? null : curr)), 2000);
    } catch {
      setActionError("Could not access clipboard. Copy URL manually.");
    }
  }

  async function handleClosePoll(idOrCode: string, adminKey: string | null) {
    setBusyId(idOrCode);
    setActionError(null);
    try {
      const res = await fetch(`/api/v1/polls/${idOrCode}/close`, {
        method: "POST",
        headers: adminKey ? { "X-Admin-Key": adminKey } : undefined,
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { detail?: string } | null;
        setActionError(err?.detail ?? "Failed to close poll");
        return;
      }
      if (isAuthenticated) {
        await queryClient.invalidateQueries({ queryKey: ["dashboard-polls"] });
      } else {
        await loadDevicePolls();
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleDuplicatePoll(idOrCode: string, adminKey: string | null) {
    setBusyId(idOrCode);
    setActionError(null);
    try {
      const res = await fetch(`/api/v1/polls/${idOrCode}/duplicate`, {
        method: "POST",
        headers: adminKey ? { "X-Admin-Key": adminKey } : undefined,
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { detail?: string } | null;
        setActionError(err?.detail ?? "Failed to duplicate poll");
        return;
      }
      const json = (await res.json()) as { data: PollAdmin & { adminKey?: string } };
      if (!isAuthenticated && json.data.adminKey) {
        try {
          window.localStorage.setItem(
            `pollpulse:created:${json.data.code}`,
            JSON.stringify({
              code: json.data.code,
              adminKey: json.data.adminKey,
              adminUrl: json.data.adminUrl,
            }),
          );
        } catch {
          // Ignore storage error
        }
        await loadDevicePolls();
      } else {
        await queryClient.invalidateQueries({ queryKey: ["dashboard-polls"] });
      }
      router.push(
        json.data.adminKey
          ? `/p/${json.data.code}/admin#key=${json.data.adminKey}`
          : `/p/${json.data.code}/admin`,
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeletePoll(poll: {
    id: string;
    code: string;
    question: string;
    adminKey: string | null;
  }) {
    setBusyId(poll.id);
    setActionError(null);
    try {
      const res = await fetch(`/api/v1/polls/${poll.id}`, {
        method: "DELETE",
        headers: poll.adminKey ? { "X-Admin-Key": poll.adminKey } : undefined,
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { detail?: string } | null;
        setActionError(err?.detail ?? "Failed to delete poll");
        return;
      }

      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(poll.id);
        return next;
      });

      setUndoQueue((prev) => [
        ...prev,
        {
          id: poll.id,
          code: poll.code,
          question: poll.question,
          adminKey: poll.adminKey,
          expiresAt: Date.now() + 10_000,
        },
      ]);

      if (isAuthenticated) {
        await queryClient.invalidateQueries({ queryKey: ["dashboard-polls"] });
      } else {
        await loadDevicePolls();
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleRestorePoll(item: { id: string; adminKey: string | null }) {
    setBusyId(item.id);
    setActionError(null);
    try {
      const res = await fetch(`/api/v1/polls/${item.id}/restore`, {
        method: "POST",
        headers: item.adminKey ? { "X-Admin-Key": item.adminKey } : undefined,
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { detail?: string } | null;
        setActionError(err?.detail ?? "Failed to restore poll");
        return;
      }

      setUndoQueue((prev) => prev.filter((entry) => entry.id !== item.id));

      if (isAuthenticated) {
        await queryClient.invalidateQueries({ queryKey: ["dashboard-polls"] });
      } else {
        await loadDevicePolls();
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleBulkAction(action: "close" | "delete") {
    if (selectedIds.size === 0) return;
    setBulkBusy(true);
    setActionError(null);
    const ids = Array.from(selectedIds);
    const allPolls = pollsQuery.data?.pages.flatMap((p) => p.data) ?? [];
    try {
      if (action === "close") {
        await Promise.all(
          ids.map((id) =>
            fetch(`/api/v1/polls/${id}/close`, { method: "POST" }),
          ),
        );
      } else {
        const results = await Promise.all(
          ids.map(async (id) => {
            const res = await fetch(`/api/v1/polls/${id}`, { method: "DELETE" });
            return res.ok ? id : null;
          }),
        );
        const deletedIds = results.filter((id): id is string => id !== null);
        const expiresAt = Date.now() + 10_000;
        const addedUndo: UndoItem[] = deletedIds.map((id) => {
          const found = allPolls.find((p) => p.id === id);
          return {
            id,
            code: found?.code ?? id,
            question: found?.question ?? "Poll",
            adminKey: null,
            expiresAt,
          };
        });
        setUndoQueue((prev) => [...prev, ...addedUndo]);
      }
      setSelectedIds(new Set());
      await queryClient.invalidateQueries({ queryKey: ["dashboard-polls"] });
    } catch {
      setActionError(`Failed to bulk ${action} selected polls`);
    } finally {
      setBulkBusy(false);
    }
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  const polls = pollsQuery.data?.pages.flatMap((page) => page.data) ?? [];
  const summary: DashboardSummary = pollsQuery.data?.pages[0]?.meta.summary ?? {
    totalPolls: polls.length,
    totalVotesThisWeek: 0,
    livePollsNow: polls.filter((p) => p.status === "OPEN").length,
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
            {isAuthenticated ? "Creator Dashboard" : "My Polls on This Device"}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {isAuthenticated
              ? `Signed in as ${userName ?? userEmail ?? "Creator"}. Counts update live across your open polls.`
              : "Anonymous polls you created in this browser. Sign in to sync across devices."}
          </p>
        </div>

        <Link
          href="/"
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-indigo-700 px-4 text-sm font-semibold text-white hover:bg-indigo-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
        >
          <PlusCircle className="h-4 w-4" aria-hidden="true" />
          <span>New poll</span>
        </Link>
      </div>

      {isOffline && (
        <div
          role="status"
          className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-950 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-100"
        >
          You are offline. Live poll updates will resume automatically when reconnected.
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-900 dark:border-red-800 dark:bg-red-950/60 dark:text-red-100"
        >
          {actionError}
        </div>
      )}

      {isAuthenticated && claimBannerCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-950 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-100">
          <span>
            Found {claimBannerCount} poll{claimBannerCount === 1 ? "" : "s"} created anonymously in
            this browser.
          </span>
          <button
            type="button"
            disabled={claimingDevicePolls}
            onClick={() => void handleClaimDevicePolls()}
            className="rounded-lg bg-indigo-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-60 cursor-pointer"
          >
            {claimingDevicePolls ? "Claiming…" : "Claim into my account"}
          </button>
        </div>
      )}

      {/* Logged-in Dashboard */}
      {isAuthenticated ? (
        <>
          {/* Summary strip */}
          <section
            aria-label="Dashboard summary"
            className="grid grid-cols-1 gap-3 sm:grid-cols-3"
          >
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Total polls
              </div>
              <div className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                {summary.totalPolls}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Votes this week
              </div>
              <div className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                {summary.totalVotesThisWeek}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Live polls now
              </div>
              <div className="mt-1 text-2xl font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
                {summary.livePollsNow}
              </div>
            </div>
          </section>

          {/* Filters, search & sort */}
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Poll status filter">
              {STATUS_TABS.map((tab) => {
                const active = statusFilter === tab.value;
                return (
                  <button
                    key={tab.value}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setStatusFilter(tab.value);
                      setSelectedIds(new Set());
                    }}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                      active
                        ? "bg-indigo-700 text-white"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
              <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search question or code..."
                  aria-label="Search polls"
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <label className="sr-only" htmlFor="dashboard-sort">
                Sort polls
              </label>
              <select
                id="dashboard-sort"
                value={sort}
                onChange={(e) => setSort(e.target.value as DashboardSort)}
                className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    Sort: {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Bulk actions bar */}
          {selectedIds.size > 0 && statusFilter !== "TRASH" && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 dark:border-indigo-900 dark:bg-indigo-950/50">
              <span className="text-xs font-semibold text-indigo-950 dark:text-indigo-100">
                {selectedIds.size} selected
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void handleBulkAction("close")}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  Close selected
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void handleBulkAction("delete")}
                  className="rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800 cursor-pointer"
                >
                  Delete selected
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => setSelectedIds(new Set())}
                  className="rounded-lg px-2 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer dark:text-slate-300"
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          {/* Poll list states */}
          {pollsQuery.isLoading ? (
            <div className="space-y-3" aria-busy="true" aria-label="Loading polls">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-900"
                />
              ))}
            </div>
          ) : pollsQuery.isError ? (
            <div
              role="alert"
              className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center dark:border-red-900 dark:bg-red-950/40"
            >
              <p className="text-sm font-semibold text-red-900 dark:text-red-100">
                Could not load your polls
              </p>
              <button
                type="button"
                onClick={() => void pollsQuery.refetch()}
                className="mt-3 rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800 cursor-pointer"
              >
                Try again
              </button>
            </div>
          ) : polls.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-700 dark:bg-slate-900">
              <p className="text-base font-bold text-slate-900 dark:text-slate-100">
                {statusFilter === "TRASH"
                  ? "Trash is empty"
                  : debouncedQ
                    ? "No polls match your search"
                    : "Create your first poll"}
              </p>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                {statusFilter === "TRASH"
                  ? "Deleted polls stay recoverable here for 30 days."
                  : "Launch a real-time poll in seconds or pick a template on the home page."}
              </p>
              {statusFilter !== "TRASH" && (
                <Link
                  href="/"
                  className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-indigo-700 px-4 text-sm font-semibold text-white hover:bg-indigo-800"
                >
                  <PlusCircle className="h-4 w-4" aria-hidden="true" />
                  <span>Create your first poll</span>
                </Link>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {polls.map((poll) => {
                const isSelected = selectedIds.has(poll.id);
                const isBusy = busyId === poll.id;
                return (
                  <article
                    key={poll.id}
                    className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex items-start gap-3">
                      {statusFilter !== "TRASH" && (
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelect(poll.id)}
                          aria-label={`Select poll ${poll.question}`}
                          className="mt-1 h-4 w-4 rounded border-slate-300 text-indigo-700 focus:ring-indigo-600 cursor-pointer"
                        />
                      )}

                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusBadge status={poll.status} />
                          <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            {poll.code}
                          </span>
                          <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                            {poll.type}
                          </span>
                        </div>

                        <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                          <Link
                            href={`/p/${poll.code}/admin`}
                            className="hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
                          >
                            {poll.question}
                          </Link>
                        </h2>

                        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
                          <span className="font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                            {poll.totalVotes ?? 0} votes
                          </span>
                          <span>
                            Created {new Date(poll.createdAt).toLocaleDateString()}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            {formatRelativeClose(poll.closesAt, poll.status)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {statusFilter === "TRASH" ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRestorePoll({ id: poll.id, adminKey: null })}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-indigo-700 px-3 text-xs font-semibold text-white hover:bg-indigo-800 cursor-pointer"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Restore</span>
                        </button>
                      ) : (
                        <>
                          <Link
                            href={`/p/${poll.code}`}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          >
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Open</span>
                          </Link>

                          <button
                            type="button"
                            onClick={() => void handleCopyLink(poll.code)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          >
                            {copiedCode === poll.code ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            <span>{copiedCode === poll.code ? "Copied" : "Copy link"}</span>
                          </button>

                          <Link
                            href={`/p/${poll.code}/admin`}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          >
                            <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Admin</span>
                          </Link>

                          {poll.status === "OPEN" && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleClosePoll(poll.id, null)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                            >
                              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Close</span>
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDuplicatePoll(poll.id, null)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          >
                            <CopyPlus className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Duplicate</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            aria-label={`Delete ${poll.question}`}
                            onClick={() =>
                              void handleDeletePoll({
                                id: poll.id,
                                code: poll.code,
                                question: poll.question,
                                adminKey: null,
                              })
                            }
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 text-xs font-semibold text-red-700 hover:bg-red-50 cursor-pointer dark:border-red-900 dark:bg-slate-950 dark:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Delete</span>
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                );
              })}

              {pollsQuery.hasNextPage && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    disabled={pollsQuery.isFetchingNextPage}
                    onClick={() => void pollsQuery.fetchNextPage()}
                    className="rounded-xl border border-slate-300 bg-white px-5 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    {pollsQuery.isFetchingNextPage ? "Loading more…" : "Load more polls"}
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      ) : (
        /* Anonymous creator "My polls on this device" view */
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50 p-4 dark:border-indigo-900 dark:bg-indigo-950/40">
            <p className="text-sm text-indigo-950 dark:text-indigo-100">
              Sign in to unlock search, live multiplexed counters, bulk actions, and 30-day Trash across all devices.
            </p>
            <Link
              href="/sign-in?callbackUrl=/dashboard"
              className="rounded-lg bg-indigo-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-800"
            >
              Sign in to sync
            </Link>
          </div>

          {deviceLoading ? (
            <div className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-900" />
          ) : devicePolls.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-700 dark:bg-slate-900">
              <p className="text-base font-bold text-slate-900 dark:text-slate-100">
                No polls found on this device
              </p>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Polls created in this browser appear here automatically.
              </p>
              <Link
                href="/"
                className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-indigo-700 px-4 text-sm font-semibold text-white hover:bg-indigo-800"
              >
                <PlusCircle className="h-4 w-4" aria-hidden="true" />
                <span>Create your first poll</span>
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              {devicePolls.map((poll) => (
                <article
                  key={poll.code}
                  className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={poll.status} />
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {poll.code}
                      </span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                        {poll.type}
                      </span>
                    </div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                      <Link href={poll.adminUrl} className="hover:underline">
                        {poll.question}
                      </Link>
                    </h2>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
                      {poll.totalVotes !== null && (
                        <span className="font-semibold tabular-nums">
                          {poll.totalVotes} votes
                        </span>
                      )}
                      <span>{formatRelativeClose(poll.closesAt, poll.status)}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Link
                      href={`/p/${poll.code}`}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Open</span>
                    </Link>

                    <button
                      type="button"
                      onClick={() => void handleCopyLink(poll.code)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      {copiedCode === poll.code ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>{copiedCode === poll.code ? "Copied" : "Copy link"}</span>
                    </button>

                    <Link
                      href={poll.adminUrl}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Admin</span>
                    </Link>

                    {poll.adminKey && poll.status === "OPEN" && (
                      <button
                        type="button"
                        disabled={busyId === poll.id}
                        onClick={() => void handleClosePoll(poll.id, poll.adminKey)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      >
                        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Close</span>
                      </button>
                    )}

                    {poll.adminKey && (
                      <button
                        type="button"
                        disabled={busyId === poll.id}
                        onClick={() => void handleDuplicatePoll(poll.id, poll.adminKey)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      >
                        <CopyPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Duplicate</span>
                      </button>
                    )}

                    {poll.adminKey && (
                      <button
                        type="button"
                        disabled={busyId === poll.id}
                        onClick={() =>
                          void handleDeletePoll({
                            id: poll.id,
                            code: poll.code,
                            question: poll.question,
                            adminKey: poll.adminKey,
                          })
                        }
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 text-xs font-semibold text-red-700 hover:bg-red-50 cursor-pointer dark:border-red-900 dark:bg-slate-950 dark:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Floating 10-second Undo toast */}
      {undoQueue.length > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 flex max-w-md flex-col gap-2"
        >
          {undoQueue.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-4 rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm text-white shadow-lg"
            >
              <span className="truncate">
                Deleted <strong className="font-semibold">{item.question}</strong>
              </span>
              <button
                type="button"
                onClick={() => void handleRestorePoll(item)}
                className="shrink-0 rounded-lg bg-indigo-500 px-3 py-1 text-xs font-bold text-white hover:bg-indigo-400 cursor-pointer"
              >
                Undo
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
