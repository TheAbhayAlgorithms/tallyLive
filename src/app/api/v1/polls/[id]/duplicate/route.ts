import { ok, withHandler } from "@/lib/http";
import { pollService } from "@/modules/polls/service";

export const POST = withHandler<{ id: string }>(async (_req, { params, ctx }) => {
  const { id } = await params;
  const created = await pollService.duplicatePoll(
    id,
    ctx.viewer,
    ctx.adminKey,
    ctx.requestId,
  );
  return ok(created, {
    status: 201,
    requestId: ctx.requestId,
    headers: {
      Location: `/api/v1/polls/${created.id}`,
    },
  });
});
