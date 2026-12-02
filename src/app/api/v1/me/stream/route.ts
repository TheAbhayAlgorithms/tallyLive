import { unauthorized } from "@/lib/errors";
import { withHandler } from "@/lib/http";
import { getRealtimeAdapter } from "@/lib/realtime";
import { listOpenPollIdsByOwner } from "@/modules/polls/repo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEARTBEAT_MS = 15_000;
const MAX_CONNECTION_AGE_MS = 55 * 60 * 1000;

export const GET = withHandler(async (req, { ctx }) => {
  if (ctx.viewer.kind !== "user") {
    throw unauthorized("Sign in to subscribe to dashboard updates");
  }

  const pollIds = await listOpenPollIdsByOwner(ctx.viewer.userId);
  const adapter = getRealtimeAdapter();
  const encoder = new TextEncoder();

  let cleanedUp = false;
  const unsubscribers: Array<() => Promise<void> | void> = [];
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let maxAgeTimer: ReturnType<typeof setTimeout> | null = null;

  const cleanup = async () => {
    if (cleanedUp) return;
    cleanedUp = true;
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    if (maxAgeTimer) clearTimeout(maxAgeTimer);
    for (const unsub of unsubscribers) {
      await Promise.resolve(unsub()).catch(() => {});
    }
  };

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const safeEnqueue = (chunk: string) => {
        if (cleanedUp) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          void cleanup();
        }
      };

      safeEnqueue(`retry: 2000\n\n`);
      safeEnqueue(
        `event: connected\ndata: ${JSON.stringify({ pollCount: pollIds.length, ts: new Date().toISOString() })}\n\n`,
      );

      for (const pollId of pollIds) {
        try {
          const unsub = await adapter.subscribe(`results:${pollId}`, (event) => {
            if (cleanedUp) return;
            if (event.type === "results") {
              safeEnqueue(
                `id: ${event.id}\nevent: results\ndata: ${JSON.stringify({
                  pollId: event.payload.pollId,
                  totalVotes: event.payload.totalVotes,
                  status: event.payload.status,
                  version: event.payload.version,
                  ts: event.ts,
                })}\n\n`,
              );
            } else if (event.type === "status") {
              safeEnqueue(
                `id: ${event.id}\nevent: status\ndata: ${JSON.stringify({
                  pollId: event.payload.pollId,
                  status: event.payload.status,
                  ts: event.ts,
                })}\n\n`,
              );
            }
          });
          unsubscribers.push(unsub);
        } catch {
          // Ignore per-poll subscription errors so remaining polls continue streaming
        }
      }

      heartbeatTimer = setInterval(() => {
        safeEnqueue(`: ping\n\n`);
      }, HEARTBEAT_MS);

      maxAgeTimer = setTimeout(() => {
        safeEnqueue(`retry: 2000\n\n`);
        void cleanup().finally(() => {
          try {
            controller.close();
          } catch {
            // already closed
          }
        });
      }, MAX_CONNECTION_AGE_MS);

      req.signal.addEventListener("abort", () => {
        void cleanup().finally(() => {
          try {
            controller.close();
          } catch {
            // already closed
          }
        });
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
      "X-Request-Id": ctx.requestId,
    },
  });
});
