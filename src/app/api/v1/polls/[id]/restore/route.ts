import { withHandler } from "@/lib/http";
import { pollService } from "@/modules/polls/service";

export const POST = withHandler<{ id: string }>(async (_req, { params, ctx }) => {
  const { id } = await params;
  const restored = await pollService.restorePoll(
    id,
    ctx.viewer,
    ctx.adminKey,
    ctx.requestId,
  );
  return { data: restored };
});
