"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BookmarkPlus,
  Check,
  Clock,
  Copy,
  CopyPlus,
  Download,
  Edit3,
  ExternalLink,
  Lock,
  Monitor,
  Plus,
  PlusCircle,
  RotateCcw,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import type {
  AuditLogEntry,
  PollAdmin,
  PollPublic,
  PollStatus,
  PollType,
  ResultsSnapshot,
  ResultsVisibility,
} from "@/contracts";
import { TEMPLATE_CATEGORIES, type TemplateCategory } from "@/modules/templates/schema";
import { useLivePoll } from "@/modules/realtime/useLivePoll";
import { Code2 } from "lucide-react";
import { EmbedGenerator } from "@/modules/embed/components/EmbedGenerator";
import { ShareSheet } from "@/modules/share/components/ShareSheet";
import { QuizLeaderboard } from "@/modules/rounds/components/QuizLeaderboard";
import type { LeaderboardEntry, RoundItem } from "@/modules/rounds/schema";
import { FreeTextWall } from "@/modules/votes/components/FreeTextWall";
import { ResultsBars } from "@/modules/votes/components/ResultsBars";
import { WordCloudView } from "@/modules/votes/components/WordCloudView";

type AdminTab = "overview" | "edit" | "insights" | "responses" | "embed" | "export" | "danger" | "activity";

interface StoredAdminInfo {
  code: string;
  adminUrl: string;
  adminKey: string | null;
}

export interface PollAdminInitialProps {
  id: string;
  code: string;
  question: string;
  description: string | null;
  type: PollType;
  maxSelections: number;
  roundsMode?: boolean;
  quizMode?: boolean;
  embedEnabled?: boolean;
  allowedOrigins?: string[];
  hideBranding?: boolean;
  suspicionScore?: number;
  flaggedVotesCount?: number;
  status: PollStatus;
  resultsVisibility: ResultsVisibility;
  requireLogin: boolean;
  allowAnonymousName: boolean;
  closesAt: string | null;
  totalVotes: number;
  version: number;
  ownerId: string | null;
  createdAt: string;
  options: Array<{ id: string; label: string; position: number; color: string | null }>;
  isCreated: boolean;
  isSessionOwner: boolean;
  initialSnapshot: ResultsSnapshot | null;
}

interface ConflictLatestState {
  question: string;
  description: string | null;
  resultsVisibility: ResultsVisibility;
  requireLogin: boolean;
  closesAt: string | null;
  version: number;
}

const VISIBILITY_OPTIONS: Array<{ value: ResultsVisibility; label: string }> = [
  { value: "ALWAYS", label: "Always visible" },
  { value: "AFTER_VOTE", label: "Visible after voting" },
  { value: "AFTER_CLOSE", label: "Visible after poll closes" },
  { value: "CREATOR_ONLY", label: "Creator only" },
];

function parseContentDispositionFilename(header: string | null): string | null {
  if (!header) return null;
  const quoted = header.match(/filename="([^"]+)"/i);
  if (quoted?.[1]) return quoted[1];
  const bare = header.match(/filename=([^;\s]+)/i);
  return bare?.[1] ?? null;
}

function toDatetimeLocalValue(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours(),
  )}:${pad(d.getMinutes())}`;
}

export function PollAdminClient(props: PollAdminInitialProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = React.useState<AdminTab>("overview");

  // Authorization state
  const [adminInfo, setAdminInfo] = React.useState<StoredAdminInfo | null>(null);
  const [authStatus, setAuthStatus] = React.useState<
    "checking" | "authorized" | "denied"
  >(props.isSessionOwner ? "authorized" : "checking");

  // Poll mutable metadata state
  const [question, setQuestion] = React.useState(props.question);
  const [description, setDescription] = React.useState(props.description);
  const [status, setStatus] = React.useState<PollStatus>(props.status);
  const [closesAt, setClosesAt] = React.useState<string | null>(props.closesAt);
  const [resultsVisibility, setResultsVisibility] = React.useState<ResultsVisibility>(
    props.resultsVisibility,
  );
  const [requireLogin, setRequireLogin] = React.useState(props.requireLogin);
  const [allowAnonymousName, setAllowAnonymousName] = React.useState(
    props.allowAnonymousName,
  );
  const [version, setVersion] = React.useState(props.version);
  const [totalVotes, setTotalVotes] = React.useState(props.totalVotes);
  const [pollOptions, setPollOptions] = React.useState(props.options);

  // Action & UI states
  const [copiedAdmin, setCopiedAdmin] = React.useState(false);
  const [confirmingClose, setConfirmingClose] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [saveNotice, setSaveNotice] = React.useState<string | null>(null);

  // Edit form draft state
  const [draftQuestion, setDraftQuestion] = React.useState(props.question);
  const [draftDescription, setDraftDescription] = React.useState(props.description ?? "");
  const [draftVisibility, setDraftVisibility] = React.useState<ResultsVisibility>(
    props.resultsVisibility,
  );
  const [draftRequireLogin, setDraftRequireLogin] = React.useState(props.requireLogin);
  const [draftAllowAnonName, setDraftAllowAnonName] = React.useState(
    props.allowAnonymousName,
  );
  const [draftClosesLocal, setDraftClosesLocal] = React.useState(
    toDatetimeLocalValue(props.closesAt),
  );
  const [draftOptions, setDraftOptions] = React.useState<string[]>(
    props.options.map((o) => o.label),
  );
  const [conflictLatest, setConflictLatest] = React.useState<ConflictLatestState | null>(null);

  // Audit log & danger zone states
  const [auditLogs, setAuditLogs] = React.useState<AuditLogEntry[]>([]);
  const [auditLoading, setAuditLoading] = React.useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = React.useState("");

  // Export & Save-as-template states
  const [exportScope, setExportScope] = React.useState<"raw" | "summary">("raw");
  const [exportBusyFormat, setExportBusyFormat] = React.useState<
    "csv" | "json" | "xlsx" | null
  >(null);
  const [showSaveTemplate, setShowSaveTemplate] = React.useState(false);
  const [templateTitle, setTemplateTitle] = React.useState(
    props.question.slice(0, 100),
  );
  const [templateCategory, setTemplateCategory] =
    React.useState<TemplateCategory>("Team");
  const [templateBusy, setTemplateBusy] = React.useState(false);
  const [templateSavedMsg, setTemplateSavedMsg] = React.useState<string | null>(
    null,
  );
  const [flaggedVotesCount, setFlaggedVotesCount] = React.useState(
    props.flaggedVotesCount ?? 0,
  );
  const [flagBusy, setFlagBusy] = React.useState(false);
  const [roundsList, setRoundsList] = React.useState<RoundItem[]>([]);
  const [leaderboardData, setLeaderboardData] = React.useState<{
    entries: LeaderboardEntry[];
    viewerEntry: LeaderboardEntry | null;
  } | null>(null);
  const [roundBusy, setRoundBusy] = React.useState(false);

  const loadRoundsAndLeaderboard = React.useCallback(async () => {
    if (!props.roundsMode && !props.quizMode) return;
    const rRes = await fetch(`/api/v1/polls/${props.code}/rounds`, { cache: "no-store" });
    if (rRes.ok) {
      const rJson = (await rRes.json()) as { data: RoundItem[] };
      setRoundsList(rJson.data);
    }
    if (props.quizMode) {
      const lRes = await fetch(`/api/v1/polls/${props.code}/leaderboard`, {
        cache: "no-store",
      });
      if (lRes.ok) {
        const lJson = (await lRes.json()) as {
          data: { entries: LeaderboardEntry[]; viewerEntry: LeaderboardEntry | null };
        };
        setLeaderboardData(lJson.data);
      }
    }
  }, [props.code, props.quizMode, props.roundsMode]);

  React.useEffect(() => {
    if (authStatus === "authorized") {
      void loadRoundsAndLeaderboard();
    }
  }, [authStatus, loadRoundsAndLeaderboard]);

  // Live results subscription
  const live = useLivePoll(props.id, props.initialSnapshot, {
    initialStatus: status,
    enabled: authStatus === "authorized",
  });

  const [ownerSnapshot, setOwnerSnapshot] = React.useState<ResultsSnapshot | null>(
    props.initialSnapshot,
  );

  React.useEffect(() => {
    if (live.snapshot) {
      setOwnerSnapshot(live.snapshot);
      setTotalVotes(live.snapshot.totalVotes);
    }
  }, [live.snapshot]);

  React.useEffect(() => {
    setStatus(live.status);
  }, [live.status]);

  // Resolve admin key from hash or localStorage and verify authorization
  React.useEffect(() => {
    if (props.isSessionOwner) {
      setAuthStatus("authorized");
      return;
    }

    if (props.ownerId !== null) {
      // Poll is owned by a specific signed-in user, and viewer is not that owner.
      setAuthStatus("denied");
      return;
    }

    let cancelled = false;

    const evaluateAdminKey = () => {
      let resolvedInfo: StoredAdminInfo | null = null;
      try {
        const hash = window.location.hash;
        if (hash.startsWith("#key=") && hash.length > 5) {
          const key = hash.slice(5);
          resolvedInfo = {
            code: props.code,
            adminKey: key,
            adminUrl: `${window.location.origin}/p/${props.code}/admin#key=${key}`,
          };
        } else {
          const raw = window.localStorage.getItem(`pollpulse:created:${props.code}`);
          if (raw) {
            const parsed = JSON.parse(raw) as StoredAdminInfo;
            if (parsed.adminKey) {
              resolvedInfo = parsed;
            }
          }
        }
      } catch {
        // Ignore storage access failures
      }

      if (!resolvedInfo?.adminKey) {
        setAuthStatus("denied");
        return;
      }

      const verifiedKey = resolvedInfo.adminKey;
      setAdminInfo(resolvedInfo);
      // Optimistically mark authorized while confirming key validity against /audit
      setAuthStatus("authorized");

      void (async () => {
        const res = await fetch(`/api/v1/polls/${props.code}/audit`, {
          headers: { "X-Admin-Key": verifiedKey },
          cache: "no-store",
        });
        if (cancelled) return;
        if (res.status === 401 || res.status === 403) {
          setAuthStatus("denied");
          return;
        }
        if (res.ok) {
          const json = (await res.json()) as { data: AuditLogEntry[] };
          setAuditLogs(json.data);
        }

        // Also fetch owner-scoped snapshot when poll resultsVisibility hides public snapshot
        const resultsRes = await fetch(`/api/v1/polls/${props.code}/results`, {
          headers: { "X-Admin-Key": verifiedKey },
          cache: "no-store",
        });
        if (!cancelled && resultsRes.ok) {
          const snapJson = (await resultsRes.json()) as { data: ResultsSnapshot };
          setOwnerSnapshot(snapJson.data);
          setTotalVotes(snapJson.data.totalVotes);
          setStatus(snapJson.data.status);
        }
      })();
    };

    evaluateAdminKey();
    window.addEventListener("hashchange", evaluateAdminKey);

    return () => {
      cancelled = true;
      window.removeEventListener("hashchange", evaluateAdminKey);
    };
  }, [props.code, props.isSessionOwner, props.ownerId]);

  const adminHeaders = React.useCallback((): Record<string, string> => {
    return {
      "Content-Type": "application/json",
      ...(adminInfo?.adminKey ? { "X-Admin-Key": adminInfo.adminKey } : {}),
    };
  }, [adminInfo]);

  // Load audit logs when switching to Activity tab
  React.useEffect(() => {
    if (authStatus !== "authorized" || activeTab !== "activity") return;
    let cancelled = false;
    setAuditLoading(true);
    void (async () => {
      try {
        const res = await fetch(`/api/v1/polls/${props.code}/audit`, {
          headers: adminInfo?.adminKey ? { "X-Admin-Key": adminInfo.adminKey } : undefined,
          cache: "no-store",
        });
        if (!cancelled && res.ok) {
          const json = (await res.json()) as { data: AuditLogEntry[] };
          setAuditLogs(json.data);
        }
      } finally {
        if (!cancelled) setAuditLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeTab, adminInfo, authStatus, props.code]);

  // Track unsaved edits in Edit tab
  const hasOptionsChanged =
    draftOptions.length !== pollOptions.length ||
    draftOptions.some((label, idx) => label !== (pollOptions[idx]?.label ?? ""));

  const isEditDirty =
    draftQuestion !== question ||
    draftDescription !== (description ?? "") ||
    draftVisibility !== resultsVisibility ||
    draftRequireLogin !== requireLogin ||
    draftAllowAnonName !== allowAnonymousName ||
    draftClosesLocal !== toDatetimeLocalValue(closesAt) ||
    (totalVotes === 0 && hasOptionsChanged);

  React.useEffect(() => {
    if (!isEditDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isEditDirty]);

  function handleTabChange(nextTab: AdminTab) {
    if (activeTab === "edit" && nextTab !== "edit" && isEditDirty) {
      const proceed = window.confirm(
        "You have unsaved changes on the Edit tab. Discard them and switch tabs?",
      );
      if (!proceed) return;
      // Reset draft back to saved server state
      setDraftQuestion(question);
      setDraftDescription(description ?? "");
      setDraftVisibility(resultsVisibility);
      setDraftRequireLogin(requireLogin);
      setDraftAllowAnonName(allowAnonymousName);
      setDraftClosesLocal(toDatetimeLocalValue(closesAt));
      setDraftOptions(pollOptions.map((o) => o.label));
    }
    setActiveTab(nextTab);
    setActionError(null);
    setSaveNotice(null);
  }

  async function copyAdminLink(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedAdmin(true);
      setTimeout(() => setCopiedAdmin(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  }

  function applyPollAdminUpdate(updated: PollAdmin) {
    setQuestion(updated.question);
    setDescription(updated.description);
    setStatus(updated.status);
    setClosesAt(updated.closesAt);
    setResultsVisibility(updated.resultsVisibility);
    setRequireLogin(Boolean(updated.requireLogin));
    setAllowAnonymousName(Boolean(updated.allowAnonymousName));
    setPollOptions(updated.options);
    if (typeof updated.version === "number") {
      setVersion(updated.version);
    } else {
      setVersion((v) => v + 1);
    }
    setDraftQuestion(updated.question);
    setDraftDescription(updated.description ?? "");
    setDraftVisibility(updated.resultsVisibility);
    setDraftRequireLogin(Boolean(updated.requireLogin));
    setDraftAllowAnonName(Boolean(updated.allowAnonymousName));
    setDraftClosesLocal(toDatetimeLocalValue(updated.closesAt));
    setDraftOptions(updated.options.map((o) => o.label));
  }

  async function handleCloseNow() {
    setBusy(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/v1/polls/${props.code}/close`, {
        method: "POST",
        headers: adminHeaders(),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { detail?: string } | null;
        setActionError(err?.detail ?? "Failed to close poll");
        return;
      }
      const json = (await res.json()) as { data: PollAdmin };
      applyPollAdminUpdate(json.data);
      setConfirmingClose(false);
    } finally {
      setBusy(false);
    }
  }

  async function handleReopen() {
    setBusy(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/v1/polls/${props.code}/reopen`, {
        method: "POST",
        headers: adminHeaders(),
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { detail?: string } | null;
        setActionError(err?.detail ?? "Failed to reopen poll");
        return;
      }
      const json = (await res.json()) as { data: PollAdmin };
      applyPollAdminUpdate(json.data);
    } finally {
      setBusy(false);
    }
  }

  async function handleExtend(minutes: number) {
    setBusy(true);
    setActionError(null);
    try {
      const baseMs = closesAt ? Math.max(Date.now(), new Date(closesAt).getTime()) : Date.now();
      const nextClosesAt = new Date(baseMs + minutes * 60_000).toISOString();
      const res = await fetch(`/api/v1/polls/${props.code}`, {
        method: "PATCH",
        headers: adminHeaders(),
        body: JSON.stringify({ closesAt: nextClosesAt, version }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { detail?: string } | null;
        setActionError(err?.detail ?? "Failed to extend poll");
        return;
      }
      const json = (await res.json()) as { data: PollAdmin };
      applyPollAdminUpdate(json.data);
    } finally {
      setBusy(false);
    }
  }

  async function submitEditSave(overrideVersion?: number) {
    setBusy(true);
    setActionError(null);
    setSaveNotice(null);
    try {
      const payload: Record<string, unknown> = {
        question: draftQuestion.trim(),
        description: draftDescription.trim() === "" ? null : draftDescription.trim(),
        resultsVisibility: draftVisibility,
        requireLogin: draftRequireLogin,
        allowAnonymousName: draftAllowAnonName,
        closesAt: draftClosesLocal ? new Date(draftClosesLocal).toISOString() : null,
        version: overrideVersion ?? version,
      };

      if (
        totalVotes === 0 &&
        (props.type === "SINGLE" || props.type === "MULTIPLE" || props.type === "RANKED") &&
        hasOptionsChanged
      ) {
        payload.options = draftOptions
          .map((l) => l.trim())
          .filter((l) => l.length > 0)
          .map((label) => ({ label }));
      }

      const res = await fetch(`/api/v1/polls/${props.code}`, {
        method: "PATCH",
        headers: adminHeaders(),
        body: JSON.stringify(payload),
      });

      if (res.status === 409) {
        // Optimistic locking conflict — load latest state for merge dialog
        const latestRes = await fetch(`/api/v1/polls/${props.code}`, {
          headers: adminInfo?.adminKey ? { "X-Admin-Key": adminInfo.adminKey } : undefined,
          cache: "no-store",
        });
        const headerVersion = Number(latestRes.headers.get("X-Poll-Version") ?? version + 1);
        if (latestRes.ok) {
          const latestJson = (await latestRes.json()) as { data: PollPublic };
          setConflictLatest({
            question: latestJson.data.question,
            description: latestJson.data.description,
            resultsVisibility: latestJson.data.resultsVisibility,
            requireLogin: Boolean(latestJson.data.requireLogin),
            closesAt: latestJson.data.closesAt,
            version: Number.isFinite(headerVersion) ? headerVersion : version + 1,
          });
        } else {
          setActionError("Edit conflict detected (409). Please reload and retry.");
        }
        return;
      }

      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { detail?: string } | null;
        setActionError(err?.detail ?? "Failed to update poll");
        return;
      }

      const json = (await res.json()) as { data: PollAdmin };
      setConflictLatest(null);
      applyPollAdminUpdate(json.data);
      setSaveNotice("Changes saved.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRotateKey() {
    setBusy(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/v1/polls/${props.code}/rotate-key`, {
        method: "POST",
        headers: adminHeaders(),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { detail?: string } | null;
        setActionError(err?.detail ?? "Failed to rotate admin key");
        return;
      }
      const json = (await res.json()) as { data: { adminKey: string; adminUrl: string } };
      const nextInfo: StoredAdminInfo = {
        code: props.code,
        adminKey: json.data.adminKey,
        adminUrl: json.data.adminUrl,
      };
      setAdminInfo(nextInfo);
      try {
        window.localStorage.setItem(
          `pollpulse:created:${props.code}`,
          JSON.stringify(nextInfo),
        );
      } catch {
        // Ignore storage error
      }
      setSaveNotice("Admin key rotated. Old admin links are now invalid.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDuplicatePoll() {
    setBusy(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/v1/polls/${props.code}/duplicate`, {
        method: "POST",
        headers: adminHeaders(),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { detail?: string } | null;
        setActionError(err?.detail ?? "Failed to duplicate poll");
        return;
      }
      const json = (await res.json()) as { data: PollAdmin & { adminKey?: string } };
      if (json.data.adminKey) {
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
        router.push(`/p/${json.data.code}/admin#key=${json.data.adminKey}`);
      } else {
        router.push(`/p/${json.data.code}/admin`);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleDeletePoll() {
    if (deleteConfirmText.trim().toUpperCase() !== "DELETE") return;
    setBusy(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/v1/polls/${props.code}`, {
        method: "DELETE",
        headers: adminHeaders(),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { detail?: string } | null;
        setActionError(err?.detail ?? "Failed to delete poll");
        return;
      }
      try {
        window.localStorage.removeItem(`pollpulse:created:${props.code}`);
      } catch {
        // Ignore storage error
      }
      router.push("/dashboard");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveAsTemplate(e: React.FormEvent) {
    e.preventDefault();
    const cleanTitle = templateTitle.trim();
    if (cleanTitle.length < 2) {
      setActionError("Template title must be at least 2 characters.");
      return;
    }
    setTemplateBusy(true);
    setActionError(null);
    setSaveNotice(null);
    setTemplateSavedMsg(null);
    try {
      const res = await fetch("/api/v1/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: cleanTitle,
          category: templateCategory,
          pollId: props.id,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { detail?: string } | null;
        setActionError(err?.detail ?? "Failed to save template");
        return;
      }
      setShowSaveTemplate(false);
      setTemplateSavedMsg(`Saved "${cleanTitle}" to My Templates (${templateCategory}).`);
      setSaveNotice("Template saved to My Templates");
    } finally {
      setTemplateBusy(false);
    }
  }

  async function downloadExport(
    format: "csv" | "json" | "xlsx",
    scope: "summary" | "raw",
  ) {
    setExportBusyFormat(format);
    setActionError(null);
    try {
      const res = await fetch(
        `/api/v1/polls/${props.code}/export?format=${format}&scope=${scope}`,
        {
          headers: adminInfo?.adminKey ? { "X-Admin-Key": adminInfo.adminKey } : undefined,
          cache: "no-store",
        },
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { detail?: string } | null;
        setActionError(err?.detail ?? "Export failed. Please try again.");
        return;
      }
      const blob = await res.blob();
      const fallbackFilename = `poll-${props.code}-${scope}.${format}`;
      const filename =
        parseContentDispositionFilename(res.headers.get("Content-Disposition")) ??
        fallbackFilename;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setExportBusyFormat(null);
    }
  }

  if (authStatus === "checking") {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
        <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
          Verifying creator access…
        </p>
      </div>
    );
  }

  if (authStatus === "denied") {
    return (
      <section
        aria-label="Access denied"
        className="space-y-4 rounded-2xl border border-red-200 bg-white p-8 text-center shadow-xs dark:border-red-900 dark:bg-slate-900"
      >
        <ShieldAlert className="mx-auto h-10 w-10 text-red-600" aria-hidden="true" />
        <h1 className="text-xl font-extrabold text-slate-900 dark:text-slate-100">
          Admin access required
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          You must sign in as the poll creator or open the secret{" "}
          <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-xs dark:bg-slate-800">
            #key=…
          </code>{" "}
          admin link to manage this poll.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Link
            href={`/p/${props.code}`}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            Go to voting page
          </Link>
          <Link
            href={`/sign-in?callbackUrl=${encodeURIComponent(`/p/${props.code}/admin`)}`}
            className="rounded-xl bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800"
          >
            Sign in
          </Link>
        </div>
      </section>
    );
  }

  const tabs: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
    { id: "overview", label: "Overview", icon: <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" /> },
    { id: "edit", label: "Edit", icon: <Edit3 className="h-3.5 w-3.5" aria-hidden="true" /> },
    { id: "insights", label: "Insights", icon: <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" /> },
    { id: "responses", label: "Responses", icon: <Copy className="h-3.5 w-3.5" aria-hidden="true" /> },
    { id: "embed", label: "Embed", icon: <Code2 className="h-3.5 w-3.5" aria-hidden="true" /> },
    { id: "export", label: "Export", icon: <Download className="h-3.5 w-3.5" aria-hidden="true" /> },
    { id: "activity", label: "Activity", icon: <Activity className="h-3.5 w-3.5" aria-hidden="true" /> },
    { id: "danger", label: "Danger zone", icon: <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> },
  ];

  return (
    <div className="space-y-6">
      {props.isCreated && (
        <div
          role="status"
          className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-100"
        >
          Poll created! Share the link or QR code below to start collecting votes.
        </div>
      )}

      {/* Header bar */}
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Poll Admin & Share
              </span>
              <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {props.code}
              </span>
            </div>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
              {question}
            </h1>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold tabular-nums text-slate-600 dark:text-slate-400">
              {totalVotes} votes
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                status === "CLOSED"
                  ? "bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200"
                  : "bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200"
              }`}
            >
              {status}
            </span>
          </div>
        </div>

        {/* Navigation tabs */}
        <div
          role="tablist"
          aria-label="Poll administration sections"
          className="flex flex-wrap gap-1.5 border-t border-slate-200 pt-4 dark:border-slate-800"
        >
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleTabChange(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  active
                    ? "bg-indigo-700 text-white"
                    : tab.id === "danger"
                      ? "bg-red-50 text-red-800 hover:bg-red-100 dark:bg-red-950/40 dark:text-red-300"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
                {tab.id === "edit" && isEditDirty && (
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-amber-400"
                    aria-label="Unsaved changes"
                  />
                )}
              </button>
            );
          })}
        </div>

        {actionError && (
          <p role="alert" className="text-xs font-semibold text-red-700 dark:text-red-400">
            {actionError}
          </p>
        )}
        {saveNotice && (
          <p role="status" className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            {saveNotice}
          </p>
        )}
      </section>

      {/* TAB 1: Overview */}
      {activeTab === "overview" && (
        <div className="space-y-6">
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                Lifecycle Controls
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/p/${props.code}/present${adminInfo?.adminKey ? `#key=${adminInfo.adminKey}` : ""}`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800"
                >
                  <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Present</span>
                </Link>
                {props.isSessionOwner && (
                  <button
                    type="button"
                    disabled={busy || templateBusy}
                    onClick={() => {
                      setTemplateSavedMsg(null);
                      setShowSaveTemplate((prev) => !prev);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Save as template</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDuplicatePoll()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <CopyPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Duplicate poll</span>
                </button>
              </div>
            </div>

            {showSaveTemplate && props.isSessionOwner && (
              <form
                onSubmit={(e) => void handleSaveAsTemplate(e)}
                className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 dark:border-indigo-900 dark:bg-indigo-950/30"
              >
                <div className="flex flex-wrap items-end gap-3">
                  <div className="min-w-[200px] flex-1 space-y-1">
                    <label
                      htmlFor="save-template-title"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      Template title
                    </label>
                    <input
                      id="save-template-title"
                      type="text"
                      value={templateTitle}
                      onChange={(e) => setTemplateTitle(e.target.value)}
                      maxLength={120}
                      required
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="save-template-category"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      Category
                    </label>
                    <select
                      id="save-template-category"
                      value={templateCategory}
                      onChange={(e) =>
                        setTemplateCategory(e.target.value as TemplateCategory)
                      }
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      {TEMPLATE_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      disabled={templateBusy}
                      className="rounded-lg bg-indigo-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-50 cursor-pointer"
                    >
                      {templateBusy ? "Saving..." : "Save template"}
                    </button>
                    <button
                      type="button"
                      disabled={templateBusy}
                      onClick={() => setShowSaveTemplate(false)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              </form>
            )}

            {templateSavedMsg && (
              <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                {templateSavedMsg}
              </p>
            )}

            {((props.suspicionScore ?? 0) >= 40 || flaggedVotesCount > 0) && (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"
              >
                <div className="space-y-0.5">
                  <p className="font-bold">Unusual voting activity detected</p>
                  {flaggedVotesCount > 0 && (
                    <p>Results currently excluding {flaggedVotesCount} flagged votes.</p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={flagBusy}
                  onClick={() => {
                    setFlagBusy(true);
                    void (async () => {
                      try {
                        const res = await fetch(
                          `/api/v1/polls/${props.code}/suspicious-votes`,
                          { method: "POST", headers: adminHeaders() },
                        );
                        if (res.ok) {
                          const json = (await res.json()) as {
                            data: { flaggedCount: number; totalVotes: number };
                          };
                          setFlaggedVotesCount(json.data.flaggedCount);
                          setTotalVotes(json.data.totalVotes);
                        }
                      } finally {
                        setFlagBusy(false);
                      }
                    })();
                  }}
                  className="rounded-lg bg-amber-800 px-3 py-1.5 font-semibold text-white hover:bg-amber-900 disabled:opacity-50 cursor-pointer"
                >
                  {flagBusy ? "Flagging..." : "Mark suspicious votes"}
                </button>
              </div>
            )}

            {(props.roundsMode || props.quizMode) && (
              <div className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 dark:border-indigo-900 dark:bg-indigo-950/20">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-900 dark:text-indigo-200">
                      Timed Rounds &amp; Quiz Console
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {roundsList.length === 0
                        ? "No rounds started yet."
                        : `Current round #${(roundsList[roundsList.length - 1]?.index ?? 0) + 1}: ${roundsList[roundsList.length - 1]?.status}`}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={roundBusy}
                      onClick={() => {
                        setRoundBusy(true);
                        void (async () => {
                          try {
                            await fetch(`/api/v1/polls/${props.code}/rounds`, {
                              method: "POST",
                              headers: adminHeaders(),
                              body: JSON.stringify({}),
                            });
                            await loadRoundsAndLeaderboard();
                          } finally {
                            setRoundBusy(false);
                          }
                        })();
                      }}
                      className="rounded-lg bg-indigo-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-50 cursor-pointer"
                    >
                      Start round
                    </button>
                    {roundsList[roundsList.length - 1]?.status === "ACTIVE" && (
                      <button
                        type="button"
                        disabled={roundBusy}
                        onClick={() => {
                          const active = roundsList[roundsList.length - 1];
                          if (!active) return;
                          setRoundBusy(true);
                          void (async () => {
                            try {
                              await fetch(`/api/v1/rounds/${active.id}/end`, {
                                method: "POST",
                                headers: adminHeaders(),
                              });
                              await loadRoundsAndLeaderboard();
                            } finally {
                              setRoundBusy(false);
                            }
                          })();
                        }}
                        className="rounded-lg border border-amber-400 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
                      >
                        End early &amp; reveal
                      </button>
                    )}
                  </div>
                </div>
                {props.quizMode && leaderboardData && (
                  <QuizLeaderboard
                    entries={leaderboardData.entries}
                    viewerEntry={leaderboardData.viewerEntry}
                  />
                )}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {status !== "CLOSED" ? (
                <>
                  {confirmingClose ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleCloseNow()}
                        className="rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800 cursor-pointer"
                      >
                        Confirm Close
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmingClose(false)}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 cursor-pointer dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmingClose(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-50 cursor-pointer dark:border-red-900 dark:bg-slate-950 dark:text-red-400"
                    >
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Close now</span>
                    </button>
                  )}

                  {[5, 15, 60].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      disabled={busy}
                      onClick={() => void handleExtend(mins)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>+{mins} min</span>
                    </button>
                  ))}
                </>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleReopen()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reopen poll</span>
                </button>
              )}
            </div>
          </section>

          {ownerSnapshot && (
            <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                  Live Results
                </h2>
                <span className="text-xs font-medium text-slate-500">
                  Connection: {live.connection}
                </span>
              </div>
              <ResultsBars snapshot={ownerSnapshot} />
            </section>
          )}

          <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <ShareSheet poll={{ code: props.code, question }} />

            {adminInfo?.adminKey && (
              <div
                role="alert"
                className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle
                    className="mt-0.5 h-5 w-5 shrink-0 text-amber-700"
                    aria-hidden="true"
                  />
                  <div className="space-y-1 text-sm">
                    <p className="font-bold">Save your secret admin link</p>
                    <p className="text-amber-900">
                      You created this poll anonymously. This admin key is shown only once—save it
                      to edit, close, or export your poll later.
                    </p>
                  </div>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    readOnly
                    aria-label="Secret admin link"
                    value={adminInfo.adminUrl}
                    className="h-10 flex-1 rounded-lg border border-amber-300 bg-white px-3 font-mono text-xs text-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => void copyAdminLink(adminInfo.adminUrl)}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-amber-900 px-4 text-sm font-semibold text-white hover:bg-amber-950 cursor-pointer"
                  >
                    {copiedAdmin ? (
                      <>
                        <Check className="h-4 w-4" aria-hidden="true" />
                        <span>Copied admin link</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" aria-hidden="true" />
                        <span>Copy admin link</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
              <Link
                href={`/p/${props.code}`}
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-700 hover:underline dark:text-indigo-400"
              >
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                <span>Open voting page</span>
              </Link>

              <Link
                href="/"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <PlusCircle className="h-4 w-4" aria-hidden="true" />
                <span>Create another poll</span>
              </Link>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: Edit */}
      {activeTab === "edit" && (
        <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          {conflictLatest && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Edit conflict detected"
              className="space-y-3 rounded-xl border border-amber-400 bg-amber-50 p-4 text-sm text-amber-950"
            >
              <p className="font-bold">Edit Conflict (Version mismatch)</p>
              <p>
                Another tab or request modified this poll to version {conflictLatest.version}. Latest
                server question: <strong>{conflictLatest.question}</strong>.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setQuestion(conflictLatest.question);
                    setDescription(conflictLatest.description);
                    setResultsVisibility(conflictLatest.resultsVisibility);
                    setRequireLogin(conflictLatest.requireLogin);
                    setClosesAt(conflictLatest.closesAt);
                    setVersion(conflictLatest.version);
                    setDraftQuestion(conflictLatest.question);
                    setDraftDescription(conflictLatest.description ?? "");
                    setDraftVisibility(conflictLatest.resultsVisibility);
                    setDraftRequireLogin(conflictLatest.requireLogin);
                    setDraftClosesLocal(toDatetimeLocalValue(conflictLatest.closesAt));
                    setConflictLatest(null);
                  }}
                  className="rounded-lg border border-amber-500 bg-white px-3 py-1.5 text-xs font-semibold text-amber-950 cursor-pointer"
                >
                  Load latest server state
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const nextV = conflictLatest.version;
                    setVersion(nextV);
                    void submitEditSave(nextV);
                  }}
                  className="rounded-lg bg-amber-900 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  Overwrite with my changes
                </button>
              </div>
            </div>
          )}

          <div className="space-y-4">
            <div>
              <label
                htmlFor="edit-question"
                className="block text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                Question
              </label>
              <input
                id="edit-question"
                type="text"
                value={draftQuestion}
                onChange={(e) => setDraftQuestion(e.target.value)}
                maxLength={300}
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="edit-description"
                className="block text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                Description (optional)
              </label>
              <textarea
                id="edit-description"
                value={draftDescription}
                onChange={(e) => setDraftDescription(e.target.value)}
                maxLength={1000}
                rows={3}
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white p-3 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            {(props.type === "SINGLE" || props.type === "MULTIPLE" || props.type === "RANKED") && (
              <div className="space-y-2 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Options
                  </span>
                  {totalVotes > 0 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDuplicatePoll()}
                      className="rounded-lg bg-slate-100 px-3 py-1 text-xs font-semibold text-indigo-700 hover:bg-slate-200 cursor-pointer dark:bg-slate-800 dark:text-indigo-300"
                    >
                      Duplicate poll to change options
                    </button>
                  )}
                </div>

                {totalVotes > 0 ? (
                  <div className="space-y-1.5">
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Options are locked once votes have been cast ({totalVotes} votes recorded).
                    </p>
                    <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700 dark:text-slate-300">
                      {pollOptions.map((opt) => (
                        <li key={opt.id}>{opt.label}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {draftOptions.map((label, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={label}
                          aria-label={`Edit option ${idx + 1}`}
                          onChange={(e) => {
                            const next = [...draftOptions];
                            next[idx] = e.target.value;
                            setDraftOptions(next);
                          }}
                          className="h-9 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                        {draftOptions.length > 2 && (
                          <button
                            type="button"
                            onClick={() =>
                              setDraftOptions((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer dark:border-slate-700 dark:text-slate-300"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    ))}
                    {draftOptions.length < 10 && (
                      <button
                        type="button"
                        onClick={() => setDraftOptions((prev) => [...prev, ""])}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 hover:underline cursor-pointer dark:text-indigo-400"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Add option</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="edit-visibility"
                  className="block text-sm font-semibold text-slate-900 dark:text-slate-100"
                >
                  Results visibility
                </label>
                <select
                  id="edit-visibility"
                  value={draftVisibility}
                  onChange={(e) => setDraftVisibility(e.target.value as ResultsVisibility)}
                  className="mt-1.5 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {VISIBILITY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="edit-closes-at"
                  className="block text-sm font-semibold text-slate-900 dark:text-slate-100"
                >
                  Close time (local timezone)
                </label>
                <input
                  id="edit-closes-at"
                  type="datetime-local"
                  value={draftClosesLocal}
                  onChange={(e) => setDraftClosesLocal(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <label className="inline-flex items-center gap-2 text-sm text-slate-800 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftRequireLogin}
                  onChange={(e) => setDraftRequireLogin(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-700"
                />
                <span>Require voters to sign in</span>
              </label>

              <label className="inline-flex items-center gap-2 text-sm text-slate-800 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftAllowAnonName}
                  onChange={(e) => setDraftAllowAnonName(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-700"
                />
                <span>Allow optional voter display name</span>
              </label>
            </div>

            <div className="flex items-center justify-between border-t border-slate-200 pt-4 dark:border-slate-800">
              <span className="text-xs text-slate-500">Version {version}</span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void submitEditSave()}
                className="rounded-xl bg-indigo-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60 cursor-pointer"
              >
                {busy ? "Saving…" : "Save changes"}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* TAB 3: Insights */}
      {activeTab === "insights" && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Poll Insights Snapshot
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <div className="text-xs font-semibold uppercase text-slate-500">Total votes</div>
              <div className="mt-1 text-2xl font-extrabold tabular-nums">{totalVotes}</div>
            </div>
            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <div className="text-xs font-semibold uppercase text-slate-500">Poll type</div>
              <div className="mt-1 text-lg font-bold">{props.type}</div>
            </div>
            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <div className="text-xs font-semibold uppercase text-slate-500">Visibility</div>
              <div className="mt-1 text-lg font-bold">{resultsVisibility}</div>
            </div>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Time-series, country breakdown, device analytics, and HyperLogLog unique viewer conversion metrics will plug in here in Feature 19.
          </p>
        </section>
      )}

      {/* TAB 4: Responses */}
      {activeTab === "responses" && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Responses &amp; Moderation
            </h2>
          </div>

          {props.type === "FREETEXT" ? (
            <FreeTextWall
              pollCode={props.code}
              answers={ownerSnapshot?.answers ?? []}
              allowUpvotes={true}
              canModerate={true}
              onHideAnswer={(answerId) => {
                void (async () => {
                  const res = await fetch(
                    `/api/v1/polls/${props.code}/answers/${answerId}`,
                    {
                      method: "PATCH",
                      headers: adminHeaders(),
                      body: JSON.stringify({ hidden: true }),
                    },
                  );
                  if (res.ok) {
                    setOwnerSnapshot((prev) =>
                      prev
                        ? {
                            ...prev,
                            answers: (prev.answers ?? []).filter((a) => a.id !== answerId),
                          }
                        : prev,
                    );
                  }
                })();
              }}
            />
          ) : props.type === "WORDCLOUD" ? (
            <WordCloudView
              words={ownerSnapshot?.words ?? []}
              totalVotes={totalVotes}
            />
          ) : (
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Votes on this poll are anonymous to the creator unless login-required public attribution is enabled.
            </p>
          )}
        </section>
      )}

      {/* TAB: Embed */}
      {activeTab === "embed" && (
        <EmbedGenerator
          code={props.code}
          initialEmbedEnabled={Boolean(props.embedEnabled)}
          initialAllowedOrigins={props.allowedOrigins ?? []}
          initialHideBranding={Boolean(props.hideBranding)}
          isSessionOwner={props.isSessionOwner}
          adminHeaders={adminHeaders}
        />
      )}

      {/* TAB 5: Export */}
      {activeTab === "export" && (
        <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Export Results
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Stream formula-safe UTF-8 CSV (BOM-encoded for Excel), structured JSON, or multi-sheet XLSX workbooks directly from the server.
            </p>
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Export scope
            </span>
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-950">
              <button
                type="button"
                aria-pressed={exportScope === "raw"}
                onClick={() => setExportScope("raw")}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  exportScope === "raw"
                    ? "bg-white text-indigo-700 shadow-xs dark:bg-slate-800 dark:text-indigo-300"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                }`}
              >
                Raw votes + summary
              </button>
              <button
                type="button"
                aria-pressed={exportScope === "summary"}
                onClick={() => setExportScope("summary")}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  exportScope === "summary"
                    ? "bg-white text-indigo-700 shadow-xs dark:bg-slate-800 dark:text-indigo-300"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                }`}
              >
                Summary only
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {exportScope === "raw"
                ? "Includes poll metadata, aggregate totals, and anonymized voter rows (real user identity is included only when login-required public votes is enabled)."
                : "Includes poll metadata and aggregate option counts without individual vote records."}
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={exportBusyFormat !== null}
              onClick={() => void downloadExport("csv", exportScope)}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60 cursor-pointer"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>
                {exportBusyFormat === "csv" ? "Exporting CSV..." : "Download CSV"}
              </span>
            </button>
            <button
              type="button"
              disabled={exportBusyFormat !== null}
              onClick={() => void downloadExport("json", exportScope)}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 cursor-pointer dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>
                {exportBusyFormat === "json" ? "Exporting JSON..." : "Download JSON"}
              </span>
            </button>
            <button
              type="button"
              disabled={exportBusyFormat !== null}
              onClick={() => void downloadExport("xlsx", exportScope)}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 cursor-pointer dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>
                {exportBusyFormat === "xlsx" ? "Exporting XLSX..." : "Download XLSX"}
              </span>
            </button>
          </div>
        </section>
      )}

      {/* TAB 6: Activity (AuditLog) */}
      {activeTab === "activity" && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Activity Log
          </h2>
          {auditLoading ? (
            <p className="text-sm text-slate-500">Loading activity log…</p>
          ) : auditLogs.length === 0 ? (
            <p className="text-sm text-slate-500">No audit events recorded yet.</p>
          ) : (
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
              {auditLogs.map((entry) => (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
                >
                  <div>
                    <span className="font-mono text-xs font-bold text-indigo-700 dark:text-indigo-400">
                      {entry.action}
                    </span>
                    <span className="ml-2 text-xs text-slate-600 dark:text-slate-400">
                      {entry.actorId ? `Actor ${entry.actorId.slice(0, 8)}…` : "Admin key / System"}
                    </span>
                  </div>
                  <time
                    dateTime={entry.createdAt}
                    className="text-xs tabular-nums text-slate-500"
                  >
                    {new Date(entry.createdAt).toLocaleString()}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* TAB 7: Danger zone */}
      {activeTab === "danger" && (
        <section className="space-y-6 rounded-2xl border border-red-200 bg-white p-6 shadow-xs dark:border-red-900 dark:bg-slate-900">
          <div>
            <h2 className="text-base font-bold text-red-800 dark:text-red-400">
              Danger Zone
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Rotate your secret admin key or move this poll to Trash (recoverable for 30 days).
            </p>
          </div>

          {adminInfo?.adminKey && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
              <div className="text-sm">
                <p className="font-bold">Rotate admin key</p>
                <p className="text-xs text-amber-900">
                  Immediately invalidates previous #key links and issues a new one.
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRotateKey()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-950 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Rotate admin key</span>
              </button>
            </div>
          )}

          <div className="space-y-3 rounded-xl border border-red-200 bg-red-50/70 p-4 dark:border-red-900/60 dark:bg-red-950/30">
            <p className="text-sm font-bold text-red-900 dark:text-red-200">
              Delete poll (soft delete)
            </p>
            <p className="text-xs text-red-800 dark:text-red-300">
              Type <code className="font-mono font-bold">DELETE</code> below to confirm moving this
              poll to Trash.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                aria-label="Type DELETE to confirm"
                placeholder="Type DELETE"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                className="h-9 rounded-lg border border-red-300 bg-white px-3 text-sm text-slate-900 dark:border-red-800 dark:bg-slate-950 dark:text-slate-100"
              />
              <button
                type="button"
                disabled={busy || deleteConfirmText.trim().toUpperCase() !== "DELETE"}
                onClick={() => void handleDeletePoll()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-red-700 px-4 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Delete poll permanently to Trash</span>
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
