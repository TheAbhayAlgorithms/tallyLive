"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  Award,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  Monitor,
  Pause,
  Play,
  RotateCcw,
  Users,
} from "lucide-react";
import type {
  PollStatus,
  PollType,
  ResultsSnapshot,
  ResultsVisibility,
  SetEvent,
} from "@/contracts";
import { useLivePoll } from "@/modules/realtime/useLivePoll";
import type { PollSetItem } from "@/modules/sets/schema";
import {
  ResultsBars,
  type PresenterStageTheme,
} from "@/modules/votes/components/ResultsBars";

export interface PresenterViewProps {
  mode: "presenter" | "screen";
  id: string;
  code: string;
  question: string;
  type: PollType;
  status: PollStatus;
  resultsVisibility: ResultsVisibility;
  totalVotes: number;
  ownerId: string | null;
  isSessionOwner: boolean;
  canSeeInitialResults: boolean;
  initialSnapshot: ResultsSnapshot | null;
  appUrl: string;
  pollSet: PollSetItem | null;
}

interface StoredAdminInfo {
  code: string;
  adminKey: string | null;
}

const STAGE_SURFACE: Record<
  PresenterStageTheme,
  {
    page: string;
    card: string;
    muted: string;
    codeBox: string;
    pill: string;
  }
> = {
  dark: {
    page: "bg-slate-950 text-white",
    card: "border-slate-800 bg-slate-900/90 text-white",
    muted: "text-slate-300",
    codeBox: "border-slate-700 bg-slate-950 text-indigo-300",
    pill: "border-slate-700 bg-slate-800 text-slate-200",
  },
  light: {
    page: "bg-slate-50 text-slate-950",
    card: "border-slate-200 bg-white text-slate-950 shadow-sm",
    muted: "text-slate-600",
    codeBox: "border-slate-300 bg-slate-100 text-indigo-800",
    pill: "border-slate-300 bg-slate-100 text-slate-800",
  },
  "high-contrast": {
    page: "bg-black text-white",
    card: "border-2 border-white bg-black text-white",
    muted: "text-amber-200",
    codeBox: "border-2 border-amber-300 bg-black text-amber-300",
    pill: "border-2 border-white bg-black text-white",
  },
};

const CONFETTI_PIECES = Array.from({ length: 18 }, (_, i) => ({
  id: i,
  left: `${5 + ((i * 5.2) % 90)}%`,
  delay: (i % 6) * 0.08,
  color: ["#6366f1", "#10b981", "#f59e0b", "#ec4899", "#38bdf8"][i % 5] ?? "#6366f1",
}));

export function PresenterView(props: PresenterViewProps) {
  const router = useRouter();
  const reducedMotion = Boolean(useReducedMotion());
  const isPresenter = props.mode === "presenter";

  const [stageTheme, setStageTheme] = React.useState<PresenterStageTheme>("dark");
  const [adminKey, setAdminKey] = React.useState<string | null>(null);
  const [authStatus, setAuthStatus] = React.useState<
    "checking" | "authorized" | "denied"
  >(
    !isPresenter || props.isSessionOwner
      ? "authorized"
      : props.ownerId !== null
        ? "denied"
        : "checking",
  );

  const [resultsVisibleOnStage, setResultsVisibleOnStage] = React.useState<boolean>(
    isPresenter ? true : props.canSeeInitialResults,
  );
  const [sortByVotes, setSortByVotes] = React.useState<boolean>(
    props.status === "CLOSED",
  );
  const [revealKey, setRevealKey] = React.useState<number>(0);
  const [controlsCollapsed, setControlsCollapsed] = React.useState<boolean>(false);
  const [idle, setIdle] = React.useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = React.useState<boolean>(false);
  const [busy, setBusy] = React.useState<boolean>(false);
  const [showCelebration, setShowCelebration] = React.useState<boolean>(false);
  const [presenterSnapshot, setPresenterSnapshot] =
    React.useState<ResultsSnapshot | null>(props.initialSnapshot);
  const prevStatusRef = React.useRef<PollStatus>(props.status);

  // Resolve anonymous admin key in presenter mode only
  React.useEffect(() => {
    if (!isPresenter) return;
    if (props.isSessionOwner) {
      setAuthStatus("authorized");
      return;
    }
    if (props.ownerId !== null) {
      setAuthStatus("denied");
      return;
    }

    let cancelled = false;
    const resolveKey = async () => {
      let foundKey: string | null = null;
      try {
        const hash = window.location.hash;
        if (hash.startsWith("#key=") && hash.length > 5) {
          foundKey = hash.slice(5);
        } else {
          const raw = window.localStorage.getItem(`pollpulse:created:${props.code}`);
          if (raw) {
            const parsed = JSON.parse(raw) as StoredAdminInfo;
            foundKey = parsed.adminKey ?? null;
          }
        }
      } catch {
        // Ignore storage error
      }

      if (!foundKey) {
        if (!cancelled) setAuthStatus("denied");
        return;
      }

      try {
        const res = await fetch(`/api/v1/polls/${props.code}/results`, {
          headers: { "X-Admin-Key": foundKey },
          cache: "no-store",
        });
        if (!res.ok) {
          if (!cancelled) setAuthStatus("denied");
          return;
        }
        const json = (await res.json()) as { data: ResultsSnapshot };
        if (!cancelled) {
          setAdminKey(foundKey);
          setPresenterSnapshot(json.data);
          setAuthStatus("authorized");
        }
      } catch {
        if (!cancelled) setAuthStatus("denied");
      }
    };

    void resolveKey();
    return () => {
      cancelled = true;
    };
  }, [isPresenter, props.code, props.isSessionOwner, props.ownerId]);

  const handleSetAdvanceEvent = React.useCallback(
    (payload: SetEvent["payload"]) => {
      if (props.pollSet && payload.setId === props.pollSet.id && payload.pollCode !== props.code) {
        router.push(`/p/${payload.pollCode}/screen?set=${payload.setId}`);
      }
    },
    [props.code, props.pollSet, router],
  );

  const live = useLivePoll(props.id, presenterSnapshot, {
    initialStatus: props.status,
    enabled: authStatus === "authorized",
    onSetEvent: !isPresenter ? handleSetAdvanceEvent : undefined,
  });

  const activeSnapshot = live.snapshot ?? presenterSnapshot;
  const activeStatus = live.status;
  const displayTotalVotes = activeSnapshot?.totalVotes ?? props.totalVotes;

  // Trigger optional celebration when poll transitions to CLOSED
  React.useEffect(() => {
    if (prevStatusRef.current !== "CLOSED" && activeStatus === "CLOSED") {
      setSortByVotes(true);
      if (!reducedMotion) {
        setShowCelebration(true);
        const t = setTimeout(() => setShowCelebration(false), 3200);
        return () => clearTimeout(t);
      }
    }
    prevStatusRef.current = activeStatus;
    return undefined;
  }, [activeStatus, reducedMotion]);

  // Wake Lock API to keep stage screen awake
  React.useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let active = true;
    const requestWakeLock = async () => {
      try {
        if ("wakeLock" in navigator && navigator.wakeLock) {
          lock = await navigator.wakeLock.request("screen");
        }
      } catch {
        // Graceful fallback when unsupported or denied
      }
    };
    if (active) {
      void requestWakeLock();
    }
    return () => {
      active = false;
      void lock?.release().catch(() => {});
    };
  }, []);

  // Auto-hide cursor & controls bar after 3 seconds of inactivity
  React.useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const resetIdle = () => {
      setIdle(false);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setIdle(true), 3000);
    };
    resetIdle();
    window.addEventListener("mousemove", resetIdle);
    window.addEventListener("keydown", resetIdle);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener("mousemove", resetIdle);
      window.removeEventListener("keydown", resetIdle);
    };
  }, []);

  // Track Fullscreen state
  React.useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const toggleFullscreen = React.useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial in headless/sandbox environments
    }
  }, []);

  const actionHeaders = React.useCallback((): Record<string, string> => {
    return {
      "Content-Type": "application/json",
      ...(adminKey ? { "X-Admin-Key": adminKey } : {}),
    };
  }, [adminKey]);

  const handleToggleVoting = React.useCallback(async () => {
    if (!isPresenter || busy) return;
    setBusy(true);
    try {
      const endpoint =
        activeStatus === "CLOSED"
          ? `/api/v1/polls/${props.code}/reopen`
          : `/api/v1/polls/${props.code}/close`;
      await fetch(endpoint, {
        method: "POST",
        headers: actionHeaders(),
        body: activeStatus === "CLOSED" ? JSON.stringify({}) : undefined,
      });
    } finally {
      setBusy(false);
    }
  }, [actionHeaders, activeStatus, busy, isPresenter, props.code]);

  const handleCloseAndReveal = React.useCallback(async () => {
    if (!isPresenter || busy) return;
    setBusy(true);
    try {
      if (activeStatus !== "CLOSED") {
        await fetch(`/api/v1/polls/${props.code}/close`, {
          method: "POST",
          headers: actionHeaders(),
        });
      }
      setResultsVisibleOnStage(true);
      setSortByVotes(true);
      setRevealKey((k) => k + 1);
    } finally {
      setBusy(false);
    }
  }, [actionHeaders, activeStatus, busy, isPresenter, props.code]);

  const setPolls = props.pollSet?.polls ?? [];
  const currentSetIdx = setPolls.findIndex((p) => p.id === props.id);
  const prevPollInSet = currentSetIdx > 0 ? setPolls[currentSetIdx - 1] ?? null : null;
  const nextPollInSet =
    currentSetIdx >= 0 && currentSetIdx < setPolls.length - 1
      ? setPolls[currentSetIdx + 1] ?? null
      : null;

  const navigatePollSet = React.useCallback(
    async (target: { id: string; code: string } | null) => {
      if (!isPresenter || !props.pollSet || !target || busy) return;
      setBusy(true);
      try {
        await fetch(`/api/v1/sets/${props.pollSet.id}/advance`, {
          method: "POST",
          headers: actionHeaders(),
          body: JSON.stringify({
            currentPollId: props.id,
            targetPollId: target.id,
          }),
        });
        const hashSuffix = adminKey ? `#key=${adminKey}` : "";
        router.push(`/p/${target.code}/present?set=${props.pollSet.id}${hashSuffix}`);
      } finally {
        setBusy(false);
      }
    },
    [actionHeaders, adminKey, busy, isPresenter, props.id, props.pollSet, router],
  );

  // Keyboard shortcuts for presenter mode
  React.useEffect(() => {
    if (!isPresenter || authStatus !== "authorized") return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT")
      ) {
        return;
      }

      if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        void toggleFullscreen();
      } else if (e.code === "Space") {
        e.preventDefault();
        setResultsVisibleOnStage((prev) => {
          const next = !prev;
          if (next) setRevealKey((k) => k + 1);
          return next;
        });
      } else if (e.key === "r" || e.key === "R") {
        e.preventDefault();
        setRevealKey((k) => k + 1);
      } else if (e.key === "s" || e.key === "S") {
        e.preventDefault();
        setSortByVotes((prev) => !prev);
      } else if (e.key === "Escape") {
        if (document.fullscreenElement) {
          void document.exitFullscreen().catch(() => {});
        } else {
          setControlsCollapsed(true);
        }
      } else if (e.key === "ArrowRight" && nextPollInSet) {
        e.preventDefault();
        void navigatePollSet(nextPollInSet);
      } else if (e.key === "ArrowLeft" && prevPollInSet) {
        e.preventDefault();
        void navigatePollSet(prevPollInSet);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    authStatus,
    isPresenter,
    navigatePollSet,
    nextPollInSet,
    prevPollInSet,
    toggleFullscreen,
  ]);

  if (isPresenter && authStatus === "checking") {
    return (
      <main className="flex h-dvh items-center justify-center bg-slate-950 text-white">
        <p className="text-base font-medium text-slate-300">Checking presenter access…</p>
      </main>
    );
  }

  if (isPresenter && authStatus === "denied") {
    return (
      <main className="flex h-dvh flex-col items-center justify-center gap-4 bg-slate-950 p-6 text-center text-white">
        <h1 className="text-2xl font-bold">Presenter Access Required</h1>
        <p className="max-w-md text-sm text-slate-300">
          Open presenter mode from your poll admin link or sign in as the poll creator.
        </p>
        <div className="flex gap-3">
          <Link
            href={`/p/${props.code}/screen`}
            className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            Open Audience Screen
          </Link>
          <Link
            href={`/p/${props.code}`}
            className="rounded-xl border border-slate-700 px-4 py-2 text-sm font-semibold text-slate-200 hover:bg-slate-800"
          >
            Back to Poll
          </Link>
        </div>
      </main>
    );
  }

  const palette = STAGE_SURFACE[stageTheme];
  const shortHost = props.appUrl.replace(/^https?:\/\//, "").replace(/\/$/, "");
  const shortDisplayUrl = `${shortHost}/${props.code}`;
  const qrForeground = stageTheme === "light" ? "0f172a" : "0f172a";

  // Winner calculation for closed celebration banner
  const winnerOption = (() => {
    if (activeStatus !== "CLOSED" || !activeSnapshot || activeSnapshot.totalVotes === 0) {
      return null;
    }
    if (activeSnapshot.winnerOptionId) {
      return (
        activeSnapshot.options.find((o) => o.id === activeSnapshot.winnerOptionId) ?? null
      );
    }
    const sorted = [...activeSnapshot.options].sort((a, b) => b.count - a.count);
    return sorted[0] ?? null;
  })();

  const screenResultsAllowed =
    isPresenter ||
    (props.resultsVisibility === "ALWAYS" ||
      (props.resultsVisibility !== "CREATOR_ONLY" && activeStatus === "CLOSED"));

  const shouldRenderResults =
    resultsVisibleOnStage && screenResultsAllowed && activeSnapshot !== null;

  return (
    <main
      className={`fixed inset-0 z-50 flex h-dvh w-screen flex-col justify-between overflow-hidden px-5 py-3 sm:px-8 sm:py-5 ${palette.page} ${
        idle ? "cursor-none" : ""
      }`}
    >
      {/* Confetti celebration overlay on poll close */}
      {showCelebration && !reducedMotion && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-20 overflow-hidden"
        >
          {CONFETTI_PIECES.map((p) => (
            <motion.span
              key={p.id}
              initial={{ y: -24, opacity: 1, rotate: 0 }}
              animate={{ y: "105vh", opacity: 0, rotate: 360 }}
              transition={{ duration: 2.6, delay: p.delay, ease: "easeOut" }}
              style={{ left: p.left, backgroundColor: p.color }}
              className="absolute top-0 h-3 w-3 rounded-xs"
            />
          ))}
        </div>
      )}

      {/* Stage Header */}
      <header className="flex shrink-0 items-start justify-between gap-6 border-b border-white/10 pb-3">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5 text-xs font-semibold">
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 ${palette.pill}`}>
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full ${
                  live.connection === "live"
                    ? "bg-emerald-500"
                    : live.connection === "reconnecting"
                      ? "bg-amber-400"
                      : "bg-slate-400"
                }`}
              />
              <span>{activeStatus === "CLOSED" ? "Closed" : "Live"}</span>
            </span>
            <span className={`inline-flex items-center gap-1 ${palette.muted}`}>
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="tabular-nums">{live.viewers} watching</span>
            </span>
            {props.pollSet && (
              <span className={`rounded-full border px-2.5 py-0.5 ${palette.pill}`}>
                {props.pollSet.title} · {Math.max(1, currentSetIdx + 1)}/{setPolls.length}
              </span>
            )}
          </div>

          <h1 className="line-clamp-2 font-extrabold leading-tight tracking-tight text-[clamp(1.4rem,2.7vw,2.65rem)]">
            {props.question}
          </h1>
        </div>

        <div className="shrink-0 text-right">
          <div className="font-mono font-black leading-none tabular-nums text-[clamp(1.75rem,3.3vw,3.4rem)]">
            {displayTotalVotes}
          </div>
          <div className={`text-xs font-semibold uppercase tracking-wider ${palette.muted}`}>
            {displayTotalVotes === 1 ? "Total vote" : "Total votes"}
          </div>
        </div>
      </header>

      {/* Main Stage Grid */}
      <div className="my-3 grid min-h-0 flex-1 grid-cols-1 items-center gap-6 lg:grid-cols-[minmax(0,1fr)_270px] xl:grid-cols-[minmax(0,1fr)_320px]">
        {/* Left: Live Results or Privacy Placeholder */}
        <div className="min-h-0 space-y-3">
          {winnerOption && shouldRenderResults && (
            <div
              role="status"
              className="flex items-center gap-2.5 rounded-xl border border-emerald-400/60 bg-emerald-950/60 px-4 py-2 text-sm font-bold text-emerald-100"
            >
              <Award className="h-5 w-5 shrink-0 text-emerald-400" aria-hidden="true" />
              <span>
                Winner: {winnerOption.label} ({winnerOption.count} votes)
              </span>
            </div>
          )}

          {shouldRenderResults && activeSnapshot ? (
            <ResultsBars
              snapshot={activeSnapshot}
              pollType={props.type}
              animate={true}
              size="presenter"
              stageTheme={stageTheme}
              externalSortByVotes={sortByVotes}
              onSortChange={setSortByVotes}
              revealKey={revealKey}
              hideHeader={true}
            />
          ) : (
            <section className={`rounded-2xl border p-8 text-center ${palette.card}`}>
              <h2 className="text-[clamp(1.25rem,2vw,1.9rem)] font-bold">
                {props.resultsVisibility === "CREATOR_ONLY" && !isPresenter
                  ? "Results are private to the host"
                  : !resultsVisibleOnStage
                    ? "Results hidden on stage"
                    : "Results will appear once voting finishes"}
              </h2>
              <p className={`mt-2 text-sm ${palette.muted}`}>
                Scan the QR code or enter code <span className="font-mono font-bold">{props.code}</span> to vote now.
              </p>
            </section>
          )}
        </div>

        {/* Right Rail: Join Instructions + QR */}
        <aside className={`flex flex-col items-center justify-center gap-3 rounded-2xl border p-4 text-center ${palette.card}`}>
          <p className={`text-xs font-bold uppercase tracking-widest ${palette.muted}`}>
            Join to Vote
          </p>

          <div className="rounded-xl bg-white p-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/api/v1/polls/${props.code}/qr?size=512&format=svg&fg=${qrForeground}&bg=ffffff`}
              alt={`QR code for poll ${props.code}`}
              className="h-36 w-36 sm:h-44 sm:w-44 xl:h-52 xl:w-52"
            />
          </div>

          <div className="w-full space-y-1.5">
            <p className={`truncate text-xs font-medium ${palette.muted}`}>
              {shortDisplayUrl}
            </p>
            <div
              className={`rounded-xl border px-3 py-2 font-mono text-[clamp(1.25rem,2vw,1.85rem)] font-black tracking-[0.2em] ${palette.codeBox}`}
            >
              {props.code}
            </div>
          </div>
        </aside>
      </div>

      {/* Presenter-only Controls Bar (NEVER rendered on /screen) */}
      {isPresenter ? (
        <footer
          className={`shrink-0 transition-opacity duration-200 ${
            idle && controlsCollapsed ? "opacity-25 hover:opacity-100" : "opacity-100"
          }`}
        >
          {controlsCollapsed ? (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setControlsCollapsed(false)}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-900/90 px-4 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 cursor-pointer"
              >
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Show Presenter Controls</span>
              </button>
            </div>
          ) : (
            <div
              role="toolbar"
              aria-label="Presenter controls"
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-700/80 bg-slate-900/95 px-3 py-2 text-xs text-slate-100 backdrop-blur"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleToggleVoting()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                >
                  {activeStatus === "CLOSED" ? (
                    <>
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Start voting</span>
                    </>
                  ) : (
                    <>
                      <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Pause voting</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCloseAndReveal()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 font-semibold hover:bg-slate-700 cursor-pointer"
                >
                  <span>Close &amp; reveal</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setResultsVisibleOnStage((prev) => {
                      const next = !prev;
                      if (next) setRevealKey((k) => k + 1);
                      return next;
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 font-semibold hover:bg-slate-700 cursor-pointer"
                  title="Shortcut: Space"
                >
                  {resultsVisibleOnStage ? (
                    <>
                      <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Hide results</span>
                    </>
                  ) : (
                    <>
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Show results</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setRevealKey((k) => k + 1)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 font-semibold hover:bg-slate-700 cursor-pointer"
                  title="Shortcut: R"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reset view</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSortByVotes((prev) => !prev)}
                  aria-pressed={sortByVotes}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 font-semibold hover:bg-slate-700 cursor-pointer"
                  title="Shortcut: S"
                >
                  <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{sortByVotes ? "Sorted" : "Original order"}</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {props.pollSet && (
                  <>
                    <button
                      type="button"
                      disabled={!prevPollInSet || busy}
                      onClick={() => void navigatePollSet(prevPollInSet)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 font-semibold disabled:opacity-40 cursor-pointer"
                      aria-label="Previous poll in set"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Prev</span>
                    </button>
                    <button
                      type="button"
                      disabled={!nextPollInSet || busy}
                      onClick={() => void navigatePollSet(nextPollInSet)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 font-semibold disabled:opacity-40 cursor-pointer"
                      aria-label="Next poll in set"
                    >
                      <span>Next poll</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </>
                )}

                <label className="sr-only" htmlFor="stage-theme-select">
                  Stage theme
                </label>
                <select
                  id="stage-theme-select"
                  value={stageTheme}
                  onChange={(e) => setStageTheme(e.target.value as PresenterStageTheme)}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 font-semibold text-slate-100"
                >
                  <option value="dark">Dark stage</option>
                  <option value="light">Light stage</option>
                  <option value="high-contrast">High contrast</option>
                </select>

                <button
                  type="button"
                  onClick={() => void toggleFullscreen()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 font-semibold hover:bg-slate-700 cursor-pointer"
                  title="Shortcut: F"
                >
                  {isFullscreen ? (
                    <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{isFullscreen ? "Exit" : "Fullscreen"}</span>
                </button>

                <Link
                  href={`/p/${props.code}/screen${props.pollSet ? `?set=${props.pollSet.id}` : ""}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 font-semibold hover:bg-slate-700"
                >
                  <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Audience screen</span>
                </Link>

                <button
                  type="button"
                  onClick={() => setControlsCollapsed(true)}
                  aria-label="Collapse presenter controls"
                  className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 hover:bg-slate-700 cursor-pointer"
                >
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </footer>
      ) : (
        <footer className={`shrink-0 text-center text-xs ${palette.muted}`}>
          PollPulse Live Audience Screen · Read-only view
        </footer>
      )}
    </main>
  );
}
