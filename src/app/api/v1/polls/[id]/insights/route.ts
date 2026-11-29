import { z } from "zod";
import { forbidden, notImplemented } from "@/lib/errors";
import { parseQuery, withHandler } from "@/lib/http";

const InsightsQuerySchema = z.object({
  granularity: z.enum(["minute", "hour", "day"]).default("hour"),
});

export const GET = withHandler<{ id: string }>(async (req, { ctx }) => {
  if (ctx.viewer.kind !== "user" && !ctx.adminKey) {
    throw forbidden("Owner session or X-Admin-Key is required");
  }
  parseQuery(req.url, InsightsQuerySchema);
  throw notImplemented("GET /api/v1/polls/{id}/insights will be implemented in Feature 19");
});
