import { z } from "zod";
import { IsoDateSchema } from "@/contracts";
import { parseBody, withHandler } from "@/lib/http";
import { reopenPollByIdOrCode } from "@/modules/polls/service";

const ReopenBodySchema = z.object({
  closesAt: IsoDateSchema.optional(),
});

export const POST = withHandler<{ id: string }>(async (req, { params, ctx }) => {
  const { id } = await params;
  let closesAt: Date | undefined;

  const contentLength = req.headers.get("content-length");
  if (contentLength && Number(contentLength) > 0) {
    const body = await parseBody(req, ReopenBodySchema);
    closesAt = body.closesAt;
  }

  const updated = await reopenPollByIdOrCode(id, closesAt, ctx.viewer, ctx.adminKey, {
    requestId: ctx.requestId,
  });
  return { data: updated };
});
