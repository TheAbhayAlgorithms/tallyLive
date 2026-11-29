import { z } from "zod";
import { forbidden, notImplemented } from "@/lib/errors";
import { parseBody, withHandler } from "@/lib/http";

const StartRoundSchema = z.object({
  durationSec: z.number().int().min(5).max(300),
  revealDelaySec: z.number().int().min(0).max(10).default(3),
});

export const POST = withHandler<{ id: string }>(async (req, { ctx }) => {
  if (ctx.viewer.kind !== "user" && !ctx.adminKey) {
    throw forbidden("Owner session or X-Admin-Key is required");
  }
  await parseBody(req, StartRoundSchema);
  throw notImplemented("POST /api/v1/polls/{id}/rounds will be implemented in Feature 15");
});
