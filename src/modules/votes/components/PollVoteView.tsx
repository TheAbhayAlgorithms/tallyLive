"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { Check, CheckCircle2, Clock, Download, Eye, Lock, Share2, WifiOff } from "lucide-react";
import type {
  CastVoteInput,
  CastVoteResult,
  PollPublic,
  ResultsSnapshot,
  RoundEvent,
} from "@/contracts";
import { useCooldown } from "@/hooks/useCooldown";
import { useLivePoll } from "@/modules/realtime/useLivePoll";
import { QuizLeaderboard } from "@/modules/rounds/components/QuizLeaderboard";
import { RoundCountdown } from "@/modules/rounds/components/RoundCountdown";
import type { LeaderboardEntry, RoundItem } from "@/modules/rounds/schema";
import { FreeTextWall } from "@/modules/votes/components/FreeTextWall";
import { ResultsBars } from "@/modules/votes/components/ResultsBars";
import { WordCloudView } from "@/modules/votes/components/WordCloudView";

const RankedBallotList = dynamic(
  () => import("@/modules/votes/components/RankedBallotList").then((m) => m.RankedBallotList),
  { ssr: true },
);

function formatRemaining(ms: number): string {
  if (ms <= 0) return "Closed";
  const totalSec = Math.floor(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (days > 0) return `Closing in ${days}d ${hours}h`;
  if (hours > 0) return `Closing in ${hours}h ${mins}m`;
  return `Closing in ${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function PollVoteView({
  initialPoll,
  initialResults,
  isAuthenticated,
  serverNow,
}: {
  initialPoll: PollPublic;
  initialResults: ResultsSnapshot | null;
  isAuthenticated: boolean;
  serverNow?: string;
}) {
  const serverSkewMs = React.useMemo(
    () => (serverNow ? new Date(serverNow).getTime() - Date.now() : 0),
    [serverNow],
  );
  const [poll, setPoll] = React.useState<PollPublic>(initialPoll);
  const [votedSnapshot, setVotedSnapshot] = React.useState<ResultsSnapshot | null>(initialResults);
  const [activeRound, setActiveRound] = React.useState<RoundItem | null>(null);
  const [leaderboard, setLeaderboard] = React.useState<{
    entries: LeaderboardEntry[];
    viewerEntry: LeaderboardEntry | null;
  }>({ entries: [], viewerEntry: null });

  const refreshRoundsAndLeaderboard = React.useCallback(async () => {
    if (!poll.roundsMode) return;
    try {
      const rRes = await fetch(`/api/v1/polls/${poll.id}/rounds`, { cache: "no-store" });
      if (rRes.ok) {
        const rJson = (await rRes.json()) as { data: RoundItem[] };
        const latest = rJson.data[rJson.data.length - 1] ?? null;
        setActiveRound(latest);
      }
      if (poll.quizMode) {
        const lRes = await fetch(`/api/v1/polls/${poll.id}/leaderboard`, {
          cache: "no-store",
        });
        if (lRes.ok) {
          const lJson = (await lRes.json()) as {
            data: { entries: LeaderboardEntry[]; viewerEntry: LeaderboardEntry | null };
          };
          setLeaderboard(lJson.data);
        }
      }
    } catch {
      // Non-fatal
    }
  }, [poll.id, poll.quizMode, poll.roundsMode]);

  React.useEffect(() => {
    void refreshRoundsAndLeaderboard();
  }, [refreshRoundsAndLeaderboard]);

  React.useEffect(() => {
    fetch(`/api/v1/polls/${poll.id}/view`, { method: "POST" }).catch(() => {});
  }, [poll.id]);

  const handleRoundEvent = React.useCallback(
    (payload: RoundEvent["payload"]) => {
      if (payload.status === "ACTIVE" && payload.startsAt && payload.endsAt) {
        setActiveRound((prev) => {
          const isNewRound = !prev || prev.index !== payload.roundIndex;
          if (isNewRound) {
            setPoll((p) => ({
              ...p,
              viewer: { ...p.viewer, hasVoted: false, canSeeResults: false, votedOptionIds: [] },
            }));
            setSelectedIds([]);
          }
          return {
            id: payload.roundId ?? prev?.id ?? "active",
            pollId: payload.pollId,
            index: payload.roundIndex,
            startsAt: payload.startsAt!,
            endsAt: payload.endsAt!,
            revealAt: null,
            points: prev?.points ?? 1000,
            status: "ACTIVE",
            answeredCount: payload.answeredCount ?? prev?.answeredCount ?? 0,
            serverNow: payload.serverNow,
          };
        });
      } else if (payload.status === "REVEALED") {
        void refreshRoundsAndLeaderboard();
        fetch(`/api/v1/polls/${poll.id}/results`, { cache: "no-store" })
          .then((res) => (res.ok ? res.json() : null))
          .then((json: { data: ResultsSnapshot } | null) => {
            if (json?.data) {
              setVotedSnapshot(json.data);
              setPoll((p) => ({
                ...p,
                viewer: { ...p.viewer, canSeeResults: true },
              }));
            }
          })
          .catch(() => {});
      }
    },
    [poll.id, refreshRoundsAndLeaderboard],
  );

  const live = useLivePoll(poll.id, votedSnapshot, {
    initialStatus: poll.status,
    enabled:
      poll.viewer.canSeeResults ||
      poll.resultsVisibility === "AFTER_CLOSE" ||
      Boolean(poll.roundsMode),
    onRoundEvent: poll.roundsMode ? handleRoundEvent : undefined,
  });
  const results = live.snapshot ?? votedSnapshot;
  const effectiveStatus = live.status ?? poll.status;

  // Unlock AFTER_CLOSE results when status transitions to CLOSED via SSE
  React.useEffect(() => {
    if (
      effectiveStatus === "CLOSED" &&
      poll.resultsVisibility === "AFTER_CLOSE" &&
      !poll.viewer.canSeeResults
    ) {
      fetch(`/api/v1/polls/${poll.id}/results`)
        .then((res) => (res.ok ? res.json() : null))
        .then((json: { data: ResultsSnapshot } | null) => {
          if (json?.data) {
            setVotedSnapshot(json.data);
            setPoll((prev) => ({
              ...prev,
              status: "CLOSED",
              totalVotes: json.data.totalVotes,
              viewer: { ...prev.viewer, canSeeResults: true },
            }));
          }
        })
        .catch(() => {});
    }
  }, [effectiveStatus, poll.id, poll.resultsVisibility, poll.viewer.canSeeResults]);

  const [selectedIds, setSelectedIds] = React.useState<string[]>(() => {
    if (initialPoll.viewer.votedOptionIds.length > 0) {
      return initialPoll.viewer.votedOptionIds;
    }
    if (initialPoll.type === "RANKED") {
      return initialPoll.options.map((o) => o.id);
    }
    return [];
  });
  const maxSelections = poll.maxSelections ?? poll.options.length;
  const maxEntries = poll.maxEntries ?? 3;
  const [textAnswer, setTextAnswer] = React.useState("");
  const [wordChips, setWordChips] = React.useState<string[]>([]);
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [isOnline, setIsOnline] = React.useState(true);
  const [queuedPayload, setQueuedPayload] = React.useState<CastVoteInput | null>(null);
  const [countdownText, setCountdownText] = React.useState<string | null>(null);
  const [helpOpen, setHelpOpen] = React.useState(false);
  const [cardRatio, setCardRatio] = React.useState<"16:9" | "1:1" | "9:16">("16:9");
  const [cardShareCopied, setCardShareCopied] = React.useState(false);
  const [reportOpen, setReportOpen] = React.useState(false);
  const [reportReason, setReportReason] = React.useState("SPAM");
  const [reportNote, setReportNote] = React.useState("");
  const [reportBusy, setReportBusy] = React.useState(false);
  const [reportSent, setReportSent] = React.useState(false);
  const { secondsLeft: cooldownSec, startFromResponse, isCoolingDown } = useCooldown();

  const idempotencyKeyRef = React.useRef<string>(
    typeof crypto !== "undefined" ? crypto.randomUUID() : `vote-${Date.now()}-000000`,
  );

  React.useEffect(() => {
    setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  React.useEffect(() => {
    if (!poll.closesAt || effectiveStatus === "CLOSED") {
      setCountdownText(effectiveStatus === "CLOSED" ? "Closed" : null);
      return;
    }
    const closesMs = new Date(poll.closesAt).getTime();
    const update = () => setCountdownText(formatRemaining(closesMs - (Date.now() + serverSkewMs)));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [poll.closesAt, effectiveStatus, serverSkewMs]);

  const submitVote = React.useCallback(
    async (payload: CastVoteInput) => {
      if (!navigator.onLine) {
        setQueuedPayload(payload);
        setErrorMsg("You are offline. Your vote is queued and will submit when back online.");
        return;
      }

      setSubmitting(true);
      setErrorMsg(null);

      const previousPoll = poll;
      const optimisticOptionIds =
        payload.kind === "single"
          ? [payload.optionId]
          : payload.kind === "multiple"
            ? payload.optionIds
            : payload.kind === "ranked"
              ? payload.ranking
              : [];

      setPoll((prev) => ({
        ...prev,
        viewer: {
          ...prev.viewer,
          hasVoted: true,
          votedOptionIds: optimisticOptionIds,
        },
      }));

      try {
        const res = await fetch(`/api/v1/polls/${poll.id}/votes`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": idempotencyKeyRef.current,
          },
          body: JSON.stringify(payload),
        });

        if (!res.ok) {
          if (res.status === 429) {
            const secs = startFromResponse(res);
            setPoll(previousPoll);
            setErrorMsg(`Too many votes right now — please try again in ${secs}s.`);
            setSubmitting(false);
            return;
          }

          const problem = (await res.json().catch(() => null)) as {
            code?: string;
            detail?: string;
          } | null;

          if (problem?.code === "ALREADY_VOTED") {
            setErrorMsg("You have already voted in this poll.");
            setSubmitting(false);
            return;
          }

          setPoll(previousPoll);
          setErrorMsg(problem?.detail ?? "Could not submit your vote. Please try again.");
          setSubmitting(false);
          return;
        }

        const json = (await res.json()) as { data: CastVoteResult };
        setQueuedPayload(null);
        setPoll((prev) => ({
          ...prev,
          totalVotes: json.data.results?.totalVotes ?? prev.totalVotes,
          viewer: json.data.viewer,
        }));
        setSelectedIds(json.data.viewer.votedOptionIds);
        if (json.data.results) {
          setVotedSnapshot(json.data.results);
        }
      } catch {
        setPoll(previousPoll);
        setErrorMsg("Network error while voting. Please try again.");
      } finally {
        setSubmitting(false);
      }
    },
    [poll, startFromResponse],
  );

  React.useEffect(() => {
    if (isOnline && queuedPayload && !submitting) {
      void submitVote(queuedPayload);
    }
  }, [isOnline, queuedPayload, submitting, submitVote]);

  const toggleOption = React.useCallback(
    (optionId: string) => {
      if (poll.viewer.hasVoted || effectiveStatus !== "OPEN") return;
      if (poll.type === "SINGLE") {
        setSelectedIds([optionId]);
      } else {
        setSelectedIds((prev) => {
          if (prev.includes(optionId)) {
            return prev.filter((id) => id !== optionId);
          }
          if (prev.length >= maxSelections) {
            if (maxSelections === 1) return [optionId];
            return prev;
          }
          return [...prev, optionId];
        });
      }
    },
    [poll.viewer.hasVoted, effectiveStatus, poll.type, maxSelections],
  );

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;

      if (e.key === "?" && !isEditable) {
        e.preventDefault();
        setHelpOpen((prev) => !prev);
        return;
      }
      if (e.key === "Escape" && helpOpen) {
        setHelpOpen(false);
        return;
      }
      if (!isEditable && e.key >= "1" && e.key <= "9") {
        const idx = Number(e.key) - 1;
        const opt = poll.options[idx];
        if (opt) {
          toggleOption(opt.id);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [helpOpen, poll.options, toggleOption]);

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (poll.type === "SINGLE") {
      const first = selectedIds[0];
      if (!first) {
        setErrorMsg("Select an option to vote.");
        return;
      }
      void submitVote({ kind: "single", optionId: first });
    } else if (poll.type === "MULTIPLE") {
      if (selectedIds.length === 0) {
        setErrorMsg("Select at least one option.");
        return;
      }
      void submitVote({ kind: "multiple", optionIds: selectedIds });
    } else if (poll.type === "RANKED") {
      if (selectedIds.length === 0) {
        setErrorMsg("Select at least one option to rank.");
        return;
      }
      void submitVote({ kind: "ranked", ranking: selectedIds });
    } else if (poll.type === "WORDCLOUD") {
      const pending = textAnswer.trim();
      const entries = [...wordChips];
      if (
        pending &&
        entries.length < maxEntries &&
        !entries.some((c) => c.toLowerCase() === pending.toLowerCase())
      ) {
        entries.push(pending);
      }
      if (entries.length === 0) {
        setErrorMsg("Add at least one word or phrase before submitting.");
        return;
      }
      void submitVote({ kind: "text", texts: entries });
    } else {
      if (!textAnswer.trim()) {
        setErrorMsg("Enter a response before submitting.");
        return;
      }
      void submitVote({ kind: "text", text: textAnswer });
    }
  }

  const isClosed = effectiveStatus === "CLOSED";
  const isDraft = effectiveStatus === "DRAFT";
  const requiresSignInBlock = Boolean(poll.requireLogin && !isAuthenticated && !poll.viewer.hasVoted);
  const needsLogin = !isAuthenticated && !poll.viewer.hasVoted && effectiveStatus === "OPEN";
  const displayTotalVotes = results?.totalVotes ?? poll.totalVotes;

  const dotColor =
    live.connection === "live"
      ? "bg-emerald-500"
      : live.connection === "reconnecting"
        ? "bg-amber-500"
        : "bg-slate-400";
  const dotLabel =
    live.connection === "live"
      ? "Live connection active"
      : live.connection === "reconnecting"
        ? "Reconnecting to live stream"
        : "Offline";

  return (
    <div className="space-y-6">
      {!isOnline && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-950"
        >
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>You are offline. Any submitted vote will be queued until connection returns.</span>
        </div>
      )}

      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
              isClosed
                ? "bg-slate-200 text-slate-800"
                : isDraft
                  ? "bg-amber-100 text-amber-900"
                  : "bg-emerald-100 text-emerald-900"
            }`}
          >
            {isClosed ? "Closed" : isDraft ? "Opening soon" : "Live"}
          </span>

          {countdownText && !isClosed && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 tabular-nums">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              {countdownText}
            </span>
          )}

          {poll.viewer.canSeeResults && (
            <span
              title={dotLabel}
              aria-label={dotLabel}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-medium text-slate-700"
            >
              <span className={`h-2 w-2 rounded-full ${dotColor}`} aria-hidden="true" />
              <span className="capitalize">{live.connection}</span>
            </span>
          )}

          <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-medium text-slate-700 tabular-nums">
            <Eye className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            {live.viewers} watching
          </span>

          {displayTotalVotes !== null && (
            <span className="text-xs font-semibold text-slate-600 tabular-nums">
              {displayTotalVotes} {displayTotalVotes === 1 ? "vote" : "votes"}
            </span>
          )}
        </div>

        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
          {poll.question}
        </h1>
        {poll.description && <p className="text-base text-slate-700">{poll.description}</p>}
      </header>

      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        <div>
          {isDraft ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs">
              <p className="text-base font-semibold text-slate-900">This poll is not open yet</p>
              <p className="mt-1 text-sm text-slate-600">Check back shortly when voting opens.</p>
            </div>
          ) : poll.viewer.hasVoted ? (
            <div
              role="status"
              className="flex items-center gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 p-5 text-emerald-950"
            >
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
              <div className="text-sm">
                <p className="font-bold">Thanks, you voted!</p>
                <p className="text-emerald-900">Your choice has been recorded.</p>
              </div>
            </div>
          ) : isClosed ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm font-medium text-slate-700 shadow-xs">
              This poll is closed and no longer accepting votes.
            </div>
          ) : requiresSignInBlock ? (
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs">
              <p className="text-base font-semibold text-slate-900">Sign in required to vote</p>
              <p className="text-sm text-slate-600">
                The poll creator requires voters to sign in before casting a ballot.
              </p>
              <a
                href={`/sign-in?callbackUrl=${encodeURIComponent(`/p/${poll.code}`)}`}
                className="inline-flex h-11 items-center justify-center rounded-xl bg-indigo-700 px-5 text-sm font-semibold text-white hover:bg-indigo-800"
              >
                Sign in to vote
              </a>
            </div>
          ) : (
            <form
              onSubmit={handleFormSubmit}
              className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6"
            >
              {poll.type === "WORDCLOUD" ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="text-vote" className="block text-sm font-semibold text-slate-900">
                      Add up to {maxEntries} {maxEntries === 1 ? "word" : "words"}
                    </label>
                    <span className="text-xs font-medium text-slate-500 tabular-nums">
                      {wordChips.length} / {maxEntries} added · {textAnswer.length}/30
                    </span>
                  </div>

                  {wordChips.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {wordChips.map((chip) => (
                        <span
                          key={chip}
                          className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-900"
                        >
                          <span>{chip}</span>
                          <button
                            type="button"
                            aria-label={`Remove ${chip}`}
                            onClick={() =>
                              setWordChips((prev) => prev.filter((c) => c !== chip))
                            }
                            className="text-indigo-700 hover:text-indigo-950 cursor-pointer"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex gap-2">
                    <input
                      id="text-vote"
                      value={textAnswer}
                      disabled={Boolean(poll.answersLocked) || wordChips.length >= maxEntries}
                      onChange={(e) => setTextAnswer(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          const clean = textAnswer.trim();
                          if (!clean) return;
                          if (wordChips.some((c) => c.toLowerCase() === clean.toLowerCase())) {
                            setErrorMsg("Duplicate word in this submission.");
                            return;
                          }
                          if (wordChips.length < maxEntries) {
                            setErrorMsg(null);
                            setWordChips((prev) => [...prev, clean]);
                            setTextAnswer("");
                          }
                        }
                      }}
                      maxLength={30}
                      placeholder={
                        poll.answersLocked
                          ? "Responses are locked"
                          : "Type a word or short phrase..."
                      }
                      className="h-12 flex-1 rounded-xl border border-slate-300 bg-white px-4 text-base text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
                    />
                    <button
                      type="button"
                      disabled={
                        Boolean(poll.answersLocked) ||
                        wordChips.length >= maxEntries ||
                        !textAnswer.trim()
                      }
                      onClick={() => {
                        const clean = textAnswer.trim();
                        if (!clean) return;
                        if (wordChips.some((c) => c.toLowerCase() === clean.toLowerCase())) {
                          setErrorMsg("Duplicate word in this submission.");
                          return;
                        }
                        setErrorMsg(null);
                        setWordChips((prev) => [...prev, clean]);
                        setTextAnswer("");
                      }}
                      className="h-12 rounded-xl border border-slate-300 bg-slate-50 px-4 text-sm font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                    >
                      Add
                    </button>
                  </div>
                </div>
              ) : poll.type === "FREETEXT" ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="text-vote" className="block text-sm font-semibold text-slate-900">
                      Your answer
                    </label>
                    <span className="text-xs font-medium text-slate-500 tabular-nums">
                      {textAnswer.length} / 280
                    </span>
                  </div>
                  <textarea
                    id="text-vote"
                    rows={3}
                    disabled={Boolean(poll.answersLocked)}
                    value={textAnswer}
                    onChange={(e) => setTextAnswer(e.target.value)}
                    maxLength={280}
                    placeholder={
                      poll.answersLocked
                        ? "Responses are locked by the host"
                        : "Share your response (up to 280 characters)..."
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white p-3.5 text-base text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
                  />
                </div>
              ) : poll.type === "RANKED" ? (
                <RankedBallotList
                  options={poll.options}
                  ranking={selectedIds}
                  onChange={setSelectedIds}
                />
              ) : (
                <div
                  role={poll.type === "SINGLE" ? "radiogroup" : "group"}
                  aria-label={poll.question}
                  className="space-y-2.5"
                >
                  {poll.type === "MULTIPLE" && (
                    <p className="text-xs font-medium text-slate-600 tabular-nums">
                      {selectedIds.length} of {maxSelections} selected
                    </p>
                  )}

                  {poll.options.map((option, idx) => {
                    const checked = selectedIds.includes(option.id);
                    const disabledMax =
                      poll.type === "MULTIPLE" &&
                      !checked &&
                      selectedIds.length >= maxSelections &&
                      maxSelections > 1;
                    const letter = String.fromCharCode(65 + idx);
                    return (
                      <label
                        key={option.id}
                        className={`flex min-h-[56px] items-center gap-3 rounded-xl border px-4 py-3 text-base font-medium transition-colors focus-within:ring-2 focus-within:ring-indigo-600 ${
                          checked
                            ? "cursor-pointer border-indigo-700 bg-indigo-50 text-indigo-950"
                            : disabledMax
                              ? "cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400"
                              : "cursor-pointer border-slate-300 bg-white text-slate-900 hover:bg-slate-50"
                        }`}
                      >
                        <input
                          type={poll.type === "SINGLE" ? "radio" : "checkbox"}
                          name="vote-option"
                          value={option.id}
                          checked={checked}
                          disabled={disabledMax}
                          onChange={() => toggleOption(option.id)}
                          className="h-4 w-4 border-slate-400 text-indigo-700 focus:ring-indigo-600"
                        />
                        <span
                          aria-hidden="true"
                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-200 font-mono text-xs font-bold text-slate-800"
                        >
                          {letter}
                        </span>
                        <span className="flex-1">{option.label}</span>
                        {checked && (
                          <Check className="h-4 w-4 text-indigo-700" aria-hidden="true" />
                        )}
                      </label>
                    );
                  })}
                </div>
              )}

              {(errorMsg || isCoolingDown) && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-300 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-900"
                >
                  {isCoolingDown
                    ? `Too many requests — try again in ${cooldownSec}s.`
                    : errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || isCoolingDown}
                className="h-12 w-full rounded-xl bg-indigo-700 px-5 text-base font-semibold text-white shadow-xs transition-colors hover:bg-indigo-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 disabled:opacity-50 cursor-pointer"
              >
                {isCoolingDown
                  ? `Try again in ${cooldownSec}s`
                  : submitting
                    ? "Submitting..."
                    : "Vote"}
              </button>

              {needsLogin && (
                <p className="text-center text-xs text-slate-500">
                  Anonymous voting enabled.{" "}
                  <a
                    href={`/sign-in?callbackUrl=${encodeURIComponent(`/p/${poll.code}`)}`}
                    className="font-semibold text-indigo-700 hover:underline"
                  >
                    Sign in
                  </a>
                </p>
              )}
            </form>
          )}
        </div>

        <div className="space-y-4">
          {poll.roundsMode && activeRound?.status === "ACTIVE" && (
            <RoundCountdown
              startsAt={activeRound.startsAt}
              endsAt={activeRound.endsAt}
              serverNow={activeRound.serverNow}
              answeredCount={activeRound.answeredCount}
            />
          )}

          {poll.viewer.canSeeResults && results ? (
            <>
              {results.correctOptionIds && results.correctOptionIds.length > 0 && (
                <div
                  role="status"
                  className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm font-bold text-emerald-950"
                >
                  Correct answer:{" "}
                  {poll.options
                    .filter((o) => results.correctOptionIds?.includes(o.id))
                    .map((o) => o.label)
                    .join(", ")}
                </div>
              )}

              {poll.type === "WORDCLOUD" ? (
                <WordCloudView
                  words={results.words ?? []}
                  totalVotes={results.totalVotes}
                />
              ) : poll.type === "FREETEXT" ? (
                <FreeTextWall
                  pollCode={poll.code}
                  answers={results.answers ?? []}
                  allowUpvotes={Boolean(poll.allowUpvotes)}
                />
              ) : (
                <ResultsBars
                  snapshot={results}
                  pollType={poll.type}
                  viewerChoice={poll.viewer.votedOptionIds}
                  animate={true}
                />
              )}

              {poll.quizMode && leaderboard.entries.length > 0 && (
                <QuizLeaderboard
                  entries={leaderboard.entries}
                  viewerEntry={leaderboard.viewerEntry}
                />
              )}

              {isClosed && poll.resultsVisibility !== "CREATOR_ONLY" && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="result-card-ratio"
                      className="text-xs font-semibold text-slate-600 dark:text-slate-400"
                    >
                      Result card
                    </label>
                    <select
                      id="result-card-ratio"
                      value={cardRatio}
                      onChange={(e) => setCardRatio(e.target.value as "16:9" | "1:1" | "9:16")}
                      className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value="16:9">16:9 Landscape</option>
                      <option value="1:1">1:1 Square</option>
                      <option value="9:16">9:16 Story</option>
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={`/api/v1/polls/${poll.code}/card?format=png&ratio=${encodeURIComponent(cardRatio)}`}
                      download={`poll-${poll.code}-${cardRatio.replace(":", "x")}.png`}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-700 px-3 text-xs font-semibold text-white hover:bg-indigo-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Download card</span>
                    </a>

                    <button
                      type="button"
                      onClick={() => {
                        const cardUrl = `${window.location.origin}/api/v1/polls/${poll.code}/card?format=png&ratio=${encodeURIComponent(cardRatio)}`;
                        if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
                          void navigator
                            .share({
                              title: poll.question,
                              text: `Results for "${poll.question}"`,
                              url: `${window.location.origin}/p/${poll.code}`,
                            })
                            .catch(() => {});
                          return;
                        }
                        if (typeof navigator !== "undefined" && navigator.clipboard) {
                          void navigator.clipboard.writeText(cardUrl).then(() => {
                            setCardShareCopied(true);
                            setTimeout(() => setCardShareCopied(false), 2000);
                          });
                        }
                      }}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{cardShareCopied ? "Copied card link" : "Share card"}</span>
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <section className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-100 p-5 text-sm font-medium text-slate-700">
              <Lock className="h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
              <span>
                {poll.resultsVisibility === "AFTER_VOTE"
                  ? "Results unlock after you vote."
                  : poll.resultsVisibility === "AFTER_CLOSE"
                    ? `Results will be revealed when voting closes${
                        poll.closesAt
                          ? ` (${new Date(poll.closesAt).toLocaleString()})`
                          : ""
                      }.`
                    : "Results are visible to the poll creator only."}
              </span>
            </section>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between border-t border-slate-200 pt-4 text-xs text-slate-500">
        <span>PollPulse · Code {poll.code}</span>
        <button
          type="button"
          onClick={() => setReportOpen(true)}
          className="font-semibold text-slate-600 hover:text-red-700 hover:underline cursor-pointer"
        >
          Report poll
        </button>
      </div>

      {reportOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Report poll"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setReportBusy(true);
              void (async () => {
                try {
                  const res = await fetch(`/api/v1/polls/${poll.code}/reports`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      reason: reportReason,
                      ...(reportNote.trim() ? { note: reportNote.trim() } : {}),
                    }),
                  });
                  if (res.ok) {
                    setReportSent(true);
                    setTimeout(() => {
                      setReportOpen(false);
                      setReportSent(false);
                      setReportNote("");
                    }, 1200);
                  }
                } finally {
                  setReportBusy(false);
                }
              })();
            }}
            className="w-full max-w-sm space-y-4 rounded-2xl bg-white p-6 shadow-xl"
          >
            <h2 className="text-lg font-bold text-slate-900">Report this poll</h2>
            {reportSent ? (
              <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm font-semibold text-emerald-900">
                Thank you. Your report has been submitted.
              </p>
            ) : (
              <>
                <div className="space-y-1">
                  <label htmlFor="report-reason" className="block text-xs font-semibold text-slate-700">
                    Reason
                  </label>
                  <select
                    id="report-reason"
                    value={reportReason}
                    onChange={(e) => setReportReason(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
                  >
                    <option value="SPAM">Spam</option>
                    <option value="HATE">Hate speech</option>
                    <option value="SEXUAL">Sexual content</option>
                    <option value="VIOLENCE">Violence</option>
                    <option value="SCAM">Scam or phishing</option>
                    <option value="OTHER">Other</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="report-note" className="block text-xs font-semibold text-slate-700">
                    Details (optional)
                  </label>
                  <textarea
                    id="report-note"
                    rows={2}
                    maxLength={500}
                    value={reportNote}
                    onChange={(e) => setReportNote(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 p-2.5 text-sm text-slate-900"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setReportOpen(false)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={reportBusy}
                    className="rounded-lg bg-red-700 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50 cursor-pointer"
                  >
                    {reportBusy ? "Submitting..." : "Submit report"}
                  </button>
                </div>
              </>
            )}
          </form>
        </div>
      )}

      {helpOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Keyboard shortcuts"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
        >
          <div className="w-full max-w-sm space-y-4 rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-slate-900">Keyboard shortcuts</h2>
            <ul className="space-y-2 text-sm text-slate-700">
              <li className="flex justify-between">
                <span>Select option 1–9</span>
                <kbd className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs">1-9</kbd>
              </li>
              <li className="flex justify-between">
                <span>Toggle shortcuts help</span>
                <kbd className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs">?</kbd>
              </li>
              <li className="flex justify-between">
                <span>Close dialog</span>
                <kbd className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs">Esc</kbd>
              </li>
            </ul>
            <button
              type="button"
              onClick={() => setHelpOpen(false)}
              className="h-10 w-full rounded-lg bg-indigo-700 text-sm font-semibold text-white hover:bg-indigo-800 cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
