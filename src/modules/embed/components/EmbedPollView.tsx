"use client";

import * as React from "react";
import { Check } from "lucide-react";
import type { CastVoteResult, PollPublic, ResultsSnapshot } from "@/contracts";
import { useLivePoll } from "@/modules/realtime/useLivePoll";
import { ResultsBars } from "@/modules/votes/components/ResultsBars";

export interface EmbedPollViewProps {
  initialPoll: PollPublic;
  initialResults: ResultsSnapshot | null;
  theme: "auto" | "light" | "dark";
  showResults: boolean;
  compact: boolean;
  accent?: string;
  hideBranding: boolean;
}

function postParentMessage(
  type: "resize" | "voted" | "ready" | "error",
  payload: Record<string, unknown>,
) {
  if (typeof window === "undefined" || window.parent === window) return;
  try {
    window.parent.postMessage(
      {
        source: "pollpulse",
        v: 1,
        type,
        payload,
      },
      "*",
    );
  } catch {
    // Ignore postMessage errors
  }
}

export function EmbedPollView({
  initialPoll,
  initialResults,
  theme,
  showResults,
  compact,
  accent,
  hideBranding,
}: EmbedPollViewProps) {
  const rootRef = React.useRef<HTMLDivElement>(null);
  const [poll, setPoll] = React.useState<PollPublic>(initialPoll);
  const [votedSnapshot, setVotedSnapshot] = React.useState<ResultsSnapshot | null>(
    initialResults,
  );
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [embedToken, setEmbedToken] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const live = useLivePoll(poll.id, votedSnapshot, {
    initialStatus: poll.status,
    enabled: showResults && poll.viewer.canSeeResults,
  });
  const results = live.snapshot ?? votedSnapshot;

  // Fetch or restore signed 24h embed token (no cookies set on load)
  React.useEffect(() => {
    const storageKey = `pollpulse:embed:${poll.id}`;
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(storageKey);
    } catch {
      // Third-party storage may be blocked; fall back gracefully
    }
    if (stored) {
      setEmbedToken(stored);
      return;
    }

    fetch("/api/v1/embed/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pollId: poll.id }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { data: { token: string } } | null) => {
        if (json?.data?.token) {
          setEmbedToken(json.data.token);
          try {
            window.localStorage.setItem(storageKey, json.data.token);
          } catch {
            // Ignore blocked storage
          }
        }
      })
      .catch(() => {});
  }, [poll.id]);

  // Notify parent of ready & height via ResizeObserver
  React.useEffect(() => {
    postParentMessage("ready", { pollCode: poll.code });

    const el = rootRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;

    const reportHeight = () => {
      const height = Math.ceil(el.getBoundingClientRect().height);
      if (height > 0) {
        postParentMessage("resize", { pollCode: poll.code, height });
      }
    };

    reportHeight();
    const observer = new ResizeObserver(reportHeight);
    observer.observe(el);
    return () => observer.disconnect();
  }, [poll.code]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const first = selectedIds[0];
    if (!first || submitting || poll.viewer.hasVoted) return;

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const bodyPayload =
        poll.type === "MULTIPLE"
          ? { kind: "multiple", optionIds: selectedIds }
          : { kind: "single", optionId: first };

      const res = await fetch(`/api/v1/polls/${poll.id}/votes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": `embed-${poll.id}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
          ...(embedToken ? { Authorization: `Bearer ${embedToken}` } : {}),
        },
        body: JSON.stringify(bodyPayload),
      });

      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { detail?: string } | null;
        const msg = err?.detail ?? "Could not submit vote";
        setErrorMsg(msg);
        postParentMessage("error", { pollCode: poll.code, message: msg });
        return;
      }

      const json = (await res.json()) as { data: CastVoteResult };
      setPoll((prev) => ({
        ...prev,
        viewer: json.data.viewer,
      }));
      if (json.data.results) {
        setVotedSnapshot(json.data.results);
      }
      postParentMessage("voted", {
        pollCode: poll.code,
        voteId: json.data.voteId,
        optionIds: selectedIds,
      });
    } finally {
      setSubmitting(false);
    }
  }

  const isDark = theme === "dark";
  const accentStyle = accent ? { backgroundColor: accent } : undefined;

  return (
    <div
      className={`fixed inset-0 z-[9999] overflow-y-auto ${
        isDark ? "bg-slate-950 text-white" : "bg-white text-slate-900"
      }`}
    >
      <div
        ref={rootRef}
        className={`mx-auto max-w-xl ${compact ? "space-y-3 p-3.5" : "space-y-4 p-5"}`}
      >
        <h1 className={`${compact ? "text-base" : "text-lg"} font-bold leading-snug`}>
          {poll.question}
        </h1>

        {!poll.viewer.hasVoted && poll.status === "OPEN" ? (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-2.5">
            {poll.options.map((opt) => {
              const checked = selectedIds.includes(opt.id);
              return (
                <label
                  key={opt.id}
                  className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm font-medium transition ${
                    checked
                      ? "border-indigo-600 bg-indigo-50/70 text-indigo-950 dark:bg-indigo-950/60 dark:text-indigo-100"
                      : isDark
                        ? "border-slate-800 bg-slate-900 text-slate-100"
                        : "border-slate-200 bg-white text-slate-900 hover:bg-slate-50"
                  }`}
                >
                  <input
                    type={poll.type === "MULTIPLE" ? "checkbox" : "radio"}
                    name="embed-vote"
                    value={opt.id}
                    checked={checked}
                    onChange={() => {
                      if (poll.type === "MULTIPLE") {
                        setSelectedIds((prev) =>
                          prev.includes(opt.id)
                            ? prev.filter((id) => id !== opt.id)
                            : [...prev, opt.id],
                        );
                      } else {
                        setSelectedIds([opt.id]);
                      }
                    }}
                    className="h-4 w-4 text-indigo-700"
                  />
                  <span className="flex-1">{opt.label}</span>
                  {checked && <Check className="h-4 w-4 text-indigo-600" aria-hidden="true" />}
                </label>
              );
            })}

            {errorMsg && (
              <p role="alert" className="text-xs font-medium text-red-600">
                {errorMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting || selectedIds.length === 0}
              style={accentStyle}
              className="h-10 w-full rounded-xl bg-indigo-700 px-4 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? "Submitting..." : "Vote"}
            </button>
          </form>
        ) : showResults && results ? (
          <ResultsBars
            snapshot={results}
            pollType={poll.type}
            viewerChoice={poll.viewer.votedOptionIds}
            animate={true}
          />
        ) : (
          <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-900">
            Thanks, your vote has been recorded.
          </p>
        )}

        {!hideBranding && (
          <div className="pt-1 text-right">
            <a
              href={`/p/${poll.code}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[11px] font-medium text-slate-500 hover:underline"
            >
              Powered by PollPulse
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
