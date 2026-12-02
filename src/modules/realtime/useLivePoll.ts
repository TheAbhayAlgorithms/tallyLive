"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { PollStatus, ResultsSnapshot, RoundEvent, SetEvent } from "@/contracts";

export type LiveConnectionState = "live" | "reconnecting" | "offline";

export interface UseLivePollOptions {
  initialStatus?: PollStatus;
  enabled?: boolean;
  onSetEvent?: (payload: SetEvent["payload"]) => void;
  onRoundEvent?: (payload: RoundEvent["payload"]) => void;
}

export interface UseLivePollResult {
  snapshot: ResultsSnapshot | null;
  status: PollStatus;
  viewers: number;
  connection: LiveConnectionState;
}

const MAX_BACKOFF_MS = 30_000;
const BASE_BACKOFF_MS = 1_000;
const HIDDEN_PAUSE_MS = 60_000;
const POLLING_INTERVAL_MS = 3_000;
const MAX_SSE_FAILURES = 3;

export function computeBackoffWithJitter(attempt: number): number {
  const exp = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, attempt));
  const jitter = Math.floor(Math.random() * 400);
  return Math.min(MAX_BACKOFF_MS, exp + jitter);
}

export function useLivePoll(
  pollId: string,
  initialSnapshot: ResultsSnapshot | null,
  options?: UseLivePollOptions,
): UseLivePollResult {
  const enabled = options?.enabled ?? true;
  const queryClient = useQueryClient();

  const [snapshot, setSnapshot] = React.useState<ResultsSnapshot | null>(initialSnapshot);
  const [status, setStatus] = React.useState<PollStatus>(
    options?.initialStatus ?? initialSnapshot?.status ?? "OPEN",
  );
  const [viewers, setViewers] = React.useState<number>(1);
  const [connection, setConnection] = React.useState<LiveConnectionState>(
    enabled ? "reconnecting" : "offline",
  );

  const latestVersionRef = React.useRef<number>(initialSnapshot?.version ?? 0);
  const etagRef = React.useRef<string | null>(null);
  const sseFailureCountRef = React.useRef<number>(0);
  const onSetEventRef = React.useRef(options?.onSetEvent);
  onSetEventRef.current = options?.onSetEvent;
  const onRoundEventRef = React.useRef(options?.onRoundEvent);
  onRoundEventRef.current = options?.onRoundEvent;

  const applySnapshot = React.useCallback(
    (next: ResultsSnapshot) => {
      if (next.version < latestVersionRef.current) {
        return;
      }
      latestVersionRef.current = next.version;
      setSnapshot(next);
      setStatus(next.status);
      queryClient.setQueryData(["poll-results", pollId], next);
    },
    [pollId, queryClient],
  );

  React.useEffect(() => {
    if (initialSnapshot && initialSnapshot.version >= latestVersionRef.current) {
      applySnapshot(initialSnapshot);
    }
  }, [initialSnapshot, applySnapshot]);

  React.useEffect(() => {
    if (!enabled) {
      setConnection("offline");
      return;
    }

    let disposed = false;
    let eventSource: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pollingTimer: ReturnType<typeof setInterval> | null = null;
    let hiddenPauseTimer: ReturnType<typeof setTimeout> | null = null;
    let isPaused = false;

    const fetchWithETag = async () => {
      try {
        const headers: HeadersInit = {};
        if (etagRef.current) {
          headers["If-None-Match"] = etagRef.current;
        }
        const res = await fetch(`/api/v1/polls/${pollId}/results`, { headers });
        if (res.status === 304) {
          setConnection("live");
          return;
        }
        if (res.ok) {
          const nextEtag = res.headers.get("ETag");
          if (nextEtag) etagRef.current = nextEtag;
          const json = (await res.json()) as { data: ResultsSnapshot };
          applySnapshot(json.data);
          setConnection("live");
        }
      } catch {
        setConnection("offline");
      }
    };

    const startPollingFallback = () => {
      if (pollingTimer || disposed) return;
      setConnection("reconnecting");
      void fetchWithETag();
      pollingTimer = setInterval(() => {
        if (!isPaused && !disposed) {
          void fetchWithETag();
        }
      }, POLLING_INTERVAL_MS);
    };

    const stopStream = () => {
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    const connectSse = () => {
      if (disposed || isPaused) return;
      if (typeof EventSource === "undefined") {
        startPollingFallback();
        return;
      }

      stopStream();
      setConnection("reconnecting");

      const es = new EventSource(`/api/v1/polls/${pollId}/stream`);
      eventSource = es;

      es.onopen = () => {
        if (disposed) return;
        sseFailureCountRef.current = 0;
        setConnection("live");
      };

      es.addEventListener("results", (evt: MessageEvent<string>) => {
        if (disposed) return;
        try {
          const next = JSON.parse(evt.data) as ResultsSnapshot;
          applySnapshot(next);
          setConnection("live");
        } catch {
          // Ignore malformed event
        }
      });

      es.addEventListener("status", (evt: MessageEvent<string>) => {
        if (disposed) return;
        try {
          const payload = JSON.parse(evt.data) as { status: PollStatus };
          setStatus(payload.status);
          if (payload.status === "CLOSED") {
            stopStream();
          }
        } catch {
          // Ignore malformed event
        }
      });

      es.addEventListener("set", (evt: MessageEvent<string>) => {
        if (disposed) return;
        try {
          const payload = JSON.parse(evt.data) as SetEvent["payload"];
          onSetEventRef.current?.(payload);
        } catch {
          // Ignore malformed event
        }
      });

      es.addEventListener("round", (evt: MessageEvent<string>) => {
        if (disposed) return;
        try {
          const payload = JSON.parse(evt.data) as RoundEvent["payload"];
          onRoundEventRef.current?.(payload);
        } catch {
          // Ignore malformed event
        }
      });

      es.addEventListener("presence", (evt: MessageEvent<string>) => {
        if (disposed) return;
        try {
          const payload = JSON.parse(evt.data) as { activeViewers: number };
          setViewers(payload.activeViewers);
        } catch {
          // Ignore malformed event
        }
      });

      es.onerror = () => {
        if (disposed) return;
        es.close();
        eventSource = null;
        sseFailureCountRef.current += 1;

        if (sseFailureCountRef.current >= MAX_SSE_FAILURES) {
          startPollingFallback();
          return;
        }

        setConnection("reconnecting");
        const delay = computeBackoffWithJitter(sseFailureCountRef.current - 1);
        reconnectTimer = setTimeout(() => {
          connectSse();
        }, delay);
      };
    };

    const handleVisibilityChange = () => {
      if (typeof document === "undefined") return;
      if (document.hidden) {
        hiddenPauseTimer = setTimeout(() => {
          isPaused = true;
          stopStream();
          setConnection("offline");
        }, HIDDEN_PAUSE_MS);
      } else {
        if (hiddenPauseTimer) {
          clearTimeout(hiddenPauseTimer);
          hiddenPauseTimer = null;
        }
        if (isPaused) {
          isPaused = false;
          void fetchWithETag();
          if (sseFailureCountRef.current < MAX_SSE_FAILURES) {
            connectSse();
          }
        }
      }
    };

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
    }

    connectSse();

    return () => {
      disposed = true;
      stopStream();
      if (pollingTimer) clearInterval(pollingTimer);
      if (hiddenPauseTimer) clearTimeout(hiddenPauseTimer);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      }
    };
  }, [pollId, enabled, applySnapshot]);

  return {
    snapshot,
    status,
    viewers,
    connection,
  };
}
