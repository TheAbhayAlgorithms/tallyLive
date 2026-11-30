import { parseJsonBody, withHandler } from "@/lib/http";
import { pollService } from "@/modules/polls/service";

export const POST = withHandler<{ id: string }>(async (req, { params, ctx }) => {
  const { id } = await params;
  let body: unknown = {};

  const contentLength = req.headers.get("content-length");
  if (contentLength && Number(contentLength) > 0) {
    body = await parseJsonBody(req);
  }

  const updated = await pollService.reopenPoll(
    id,
    body,
    ctx.viewer,
    ctx.adminKey,
    ctx.requestId,
  );
  return { data: updated };
});
