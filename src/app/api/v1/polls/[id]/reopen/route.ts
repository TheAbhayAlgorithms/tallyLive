import { z } from "zod";
import { IsoDateSchema } from "@/contracts";
import { forbidden, notImplemented } from "@/lib/errors";
import { parseBody, withHandler } from "@/lib/http";

const ReopenBodySchema = z.object({
  closesAt: IsoDateSchema.optional(),
});

export const POST = withHandler<{ id: string }>(async (req, { ctx }) => {
  if (ctx.viewer.kind !== "user" && !ctx.adminKey) {
    throw forbidden("Owner session or X-Admin-Key is required");
  }
  if (req.headers.get("content-length")) {
    await parseBody(req, ReopenBodySchema);
  }
  throw notImplemented("POST /api/v1/polls/{id}/reopen will be implemented in Feature 5");
});
