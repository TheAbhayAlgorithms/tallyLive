import crypto from "crypto";
import { RATE_LIMIT_POLICIES } from "@/config/limits";
import type { SseEvent } from "@/contracts";
import { db } from "@/lib/db";
import { rateLimited } from "@/lib/errors";
import { checkRateLimit, getClientIp, hashIpAddress, withHandler } from "@/lib/http";
import { getRealtimeAdapter } from "@/lib/realtime";
import { canSeeResults } from "@/modules/polls/visibility";
import { resolveStoredVoterId, voteService } from "@/modules/votes/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_STREAMS_PER_VOTER = 5;
const MAX_STREAMS_PER_INSTANCE = 10_000;
const THROTTLE_MS = 250;
const HEARTBEAT_MS = 15_000;
const MAX_CONNECTION_AGE_MS = 55 * 60 * 1000;

const globalForStreams = globalThis as unknown as {
  activeStreamCounts:
    | {
        total: number;
        byVoter: Map<string, number>;
      }
    | undefined;
};

function getStreamTracker() {
  if (!globalForStreams.activeStreamCounts) {
    globalForStreams.activeStreamCounts = {
      total: 0,
      byVoter: new Map<string, number>(),
    };
  }
  return globalForStreams.activeStreamCounts;
}

export const GET = withHandler<{ id: string }>(async (req, { params, ctx }) => {
  const { id } = await params;
  const voterKey = ctx.viewer.kind === "user" ? ctx.viewer.userId : ctx.viewer.voterId;
  const ipHash = hashIpAddress(getClientIp(req));
  const sseIpRl = await checkRateLimit({
    key: `sse:ip:${ipHash}:${voterKey}`,
    limit: RATE_LIMIT_POLICIES.sseConnectPerIp.limit,
    windowSeconds: RATE_LIMIT_POLICIES.sseConnectPerIp.windowSec,
    failMode: "open",
  });
  ctx.rateLimit = sseIpRl;
  if (!sseIpRl.allowed) {
    throw rateLimited(sseIpRl.retryAfterSeconds, "Too many stream connection attempts");
  }

  const tracker = getStreamTracker();

  const currentVoterStreams = tracker.byVoter.get(voterKey) ?? 0;
  if (tracker.total >= MAX_STREAMS_PER_INSTANCE || currentVoterStreams >= MAX_STREAMS_PER_VOTER) {
    throw rateLimited(5, "Too many concurrent live streams");
  }

  const { poll, isOwner, version } = await voteService.getPollForViewer(
    id,
    ctx.viewer,
    ctx.adminKey,
  );
  let canSee = poll.viewer.canSeeResults;
  let hasVoted = poll.viewer.hasVoted;
  const storedVoterId = resolveStoredVoterId(ctx.viewer);

  const initialSnapshot = canSee
    ? (await voteService.getPollResults(id, ctx.viewer, ctx.adminKey)).snapshot
    : null;

  const adapter = getRealtimeAdapter();
  const encoder = new TextEncoder();
  const clientId = crypto.randomUUID();
  const resultsChannel = `results:${poll.id}`;
  const presenceChannel = `poll:${poll.id}`;

  tracker.total += 1;
  tracker.byVoter.set(voterKey, currentVoterStreams + 1);

  let cleanedUp = false;
  let unsubscribe: (() => Promise<void> | void) | null = null;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let maxAgeTimer: ReturnType<typeof setTimeout> | null = null;
  let throttleTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingResultsEvent: SseEvent | null = null;
  let lastResultsSentAt = 0;

  const releaseTracker = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    tracker.total = Math.max(0, tracker.total - 1);
    const cur = tracker.byVoter.get(voterKey) ?? 0;
    if (cur <= 1) {
      tracker.byVoter.delete(voterKey);
    } else {
      tracker.byVoter.set(voterKey, cur - 1);
    }
  };

  const cleanup = async () => {
    releaseTracker();
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (maxAgeTimer) {
      clearTimeout(maxAgeTimer);
      maxAgeTimer = null;
    }
    if (throttleTimer) {
      clearTimeout(throttleTimer);
      throttleTimer = null;
    }
    if (unsubscribe) {
      await unsubscribe();
      unsubscribe = null;
    }
    const remaining = await adapter.presence.leave(presenceChannel, clientId);
    await adapter
      .publish(resultsChannel, {
        id: `${Date.now()}`,
        type: "presence",
        ts: new Date().toISOString(),
        payload: { pollId: poll.id, activeViewers: remaining },
      })
      .catch(() => {});
  };

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const safeEnqueue = (text: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          closed = true;
        }
      };

      const sendSseEvent = (event: SseEvent) => {
        safeEnqueue(
          `id: ${event.id}\nevent: ${event.type}\ndata: ${JSON.stringify(event.payload)}\n\n`,
        );
      };

      const closeStream = async () => {
        if (closed) return;
        closed = true;
        await cleanup();
        try {
          controller.close();
        } catch {
          // Already closed
        }
      };

      safeEnqueue("retry: 2000\n\n");

      const lastEventIdHeader = req.headers.get("last-event-id");
      const lastEventVersion = lastEventIdHeader ? Number(lastEventIdHeader) : null;

      if (
        initialSnapshot &&
        (lastEventVersion === null ||
          Number.isNaN(lastEventVersion) ||
          lastEventVersion < initialSnapshot.version)
      ) {
        sendSseEvent({
          id: String(initialSnapshot.version),
          type: "results",
          ts: initialSnapshot.updatedAt,
          payload: initialSnapshot,
        });
      }

      sendSseEvent({
        id: String(version),
        type: "status",
        ts: new Date().toISOString(),
        payload: {
          pollId: poll.id,
          status: poll.status,
          closedAt: null,
        },
      });

      const activeViewers = await adapter.presence.join(presenceChannel, clientId);
      sendSseEvent({
        id: String(Date.now()),
        type: "presence",
        ts: new Date().toISOString(),
        payload: { pollId: poll.id, activeViewers },
      });

      const flushPendingResults = () => {
        if (!pendingResultsEvent) return;
        const evt = pendingResultsEvent;
        pendingResultsEvent = null;
        lastResultsSentAt = Date.now();
        sendSseEvent(evt);
      };

      unsubscribe = await adapter.subscribe(resultsChannel, async (event) => {
        if (event.type === "results") {
          // Re-evaluate AFTER_VOTE if viewer just voted without reconnecting
          if (!canSee && poll.resultsVisibility === "AFTER_VOTE") {
            const vote = await db.vote.findUnique({
              where: { pollId_voterId: { pollId: poll.id, voterId: storedVoterId } },
              select: { id: true },
            });
            if (vote) {
              hasVoted = true;
              canSee = canSeeResults(
                {
                  status: poll.status,
                  opensAt: null,
                  closesAt: poll.closesAt ? new Date(poll.closesAt) : null,
                  resultsVisibility: poll.resultsVisibility,
                },
                { hasVoted, isOwner },
              ).allowed;
            }
          }

          if (!canSee) return;

          const elapsed = Date.now() - lastResultsSentAt;
          if (elapsed >= THROTTLE_MS && !throttleTimer) {
            lastResultsSentAt = Date.now();
            sendSseEvent(event);
          } else {
            pendingResultsEvent = event;
            if (!throttleTimer) {
              throttleTimer = setTimeout(() => {
                throttleTimer = null;
                flushPendingResults();
              }, Math.max(0, THROTTLE_MS - elapsed));
            }
          }
          return;
        }

        if (event.type === "status" && event.payload.status === "CLOSED" && !canSee) {
          const check = canSeeResults(
            {
              status: "CLOSED",
              opensAt: null,
              closesAt: null,
              resultsVisibility: poll.resultsVisibility,
            },
            { hasVoted, isOwner },
          );
          if (check.allowed) {
            canSee = true;
            try {
              const { snapshot } = await voteService.getPollResults(id, ctx.viewer, ctx.adminKey);
              sendSseEvent({
                id: String(snapshot.version),
                type: "results",
                ts: snapshot.updatedAt,
                payload: snapshot,
              });
            } catch {
              // Ignore
            }
          }
        }

        sendSseEvent(event);
        if (event.type === "status" && event.payload.status === "CLOSED") {
          void closeStream();
        }
      });

      heartbeatTimer = setInterval(() => {
        safeEnqueue(": ping\n\n");
      }, HEARTBEAT_MS);

      maxAgeTimer = setTimeout(() => {
        safeEnqueue("retry: 2000\n\n");
        void closeStream();
      }, MAX_CONNECTION_AGE_MS);

      req.signal.addEventListener("abort", () => {
        void closeStream();
      });
    },
    async cancel() {
      await cleanup();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      "X-Results-Scope": isOwner ? "owner" : "viewer",
    },
  });
});
