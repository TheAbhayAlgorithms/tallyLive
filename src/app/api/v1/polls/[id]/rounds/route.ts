import { ok, parseJsonBody, withHandler } from "@/lib/http";
import { listPollRounds, startPollRound } from "@/modules/rounds/service";

export const GET = withHandler<{ id: string }>(async (_req, { params }) => {
  const { id } = await params;
  const rounds = await listPollRounds(id);
  return {
    data: rounds,
    headers: {
      "Cache-Control": "private, no-store",
    },
  };
});

export const POST = withHandler<{ id: string }>(async (req, { params, ctx }) => {
  const { id } = await params;
  const rawBody = await parseJsonBody(req).catch(() => ({}));
  const started = await startPollRound(id, rawBody, ctx.viewer, ctx.adminKey);
  return ok(started, {
    status: 201,
    requestId: ctx.requestId,
    headers: {
      "Cache-Control": "private, no-store",
    },
  });
});
