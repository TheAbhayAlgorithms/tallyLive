import { features } from "@/config/features";
import { NotFoundError } from "@/lib/errors";
import { withApiHandler } from "@/lib/http";
import { getRealtimeAdapter } from "@/lib/realtime";
import { pollService } from "@/modules/polls/service";

export const dynamic = "force-dynamic";

export const GET = withApiHandler<{ id: string }>(async (req, { params, ctx }) => {
  if (!features.sseLiveUpdates) {
    throw new NotFoundError("Live SSE updates are disabled");
  }

  const { id } = await params;
  const initial = await pollService.getPollResults(id);
  const adapter = getRealtimeAdapter();
  const encoder = new TextEncoder();

  let unsubscribe: (() => Promise<void> | void) | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const sendEvent = (eventName: string, data: unknown) => {
        const chunk = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
        controller.enqueue(encoder.encode(chunk));
      };

      sendEvent("poll.updated", initial);

      unsubscribe = await adapter.subscribe(`poll:${initial.pollId}`, (event) => {
        try {
          sendEvent(event.type, event.payload);
        } catch {
          // Stream may already be closed
        }
      });

      heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": keepalive\n\n"));
        } catch {
          // Stream may already be closed
        }
      }, 15_000);

      const cleanup = async () => {
        if (heartbeat) {
          clearInterval(heartbeat);
          heartbeat = null;
        }
        if (unsubscribe) {
          await unsubscribe();
          unsubscribe = null;
        }
      };

      req.signal.addEventListener("abort", () => {
        void cleanup();
      });
    },
    async cancel() {
      if (heartbeat) {
        clearInterval(heartbeat);
        heartbeat = null;
      }
      if (unsubscribe) {
        await unsubscribe();
        unsubscribe = null;
      }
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
