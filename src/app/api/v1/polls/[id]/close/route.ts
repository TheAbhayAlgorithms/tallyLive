import { withHandler } from "@/lib/http";
import { pollService } from "@/modules/polls/service";

export const POST = withHandler<{ id: string }>(async (_req, { params, ctx }) => {
  const { id } = await params;
  const updated = await pollService.closePoll(id, ctx.viewer, ctx.adminKey, ctx.requestId);
  return { data: updated };
});
