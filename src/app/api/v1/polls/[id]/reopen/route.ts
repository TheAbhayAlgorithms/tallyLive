import { z } from "zod";
import { IsoDateSchema } from "@/contracts";
import { parseBody, withHandler } from "@/lib/http";
import { pollService } from "@/modules/polls/service";

const ReopenBodySchema = z.object({
  closesAt: IsoDateSchema.optional(),
});

export const POST = withHandler<{ id: string }>(async (req, { params, ctx }) => {
  const { id } = await params;
  let body: { closesAt?: Date } = {};

  const contentLength = req.headers.get("content-length");
  if (contentLength && Number(contentLength) > 0) {
    body = await parseBody(req, ReopenBodySchema);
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
