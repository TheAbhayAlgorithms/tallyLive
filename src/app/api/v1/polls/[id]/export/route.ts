import { z } from "zod";
import { forbidden, notImplemented } from "@/lib/errors";
import { parseQuery, withHandler } from "@/lib/http";

const ExportQuerySchema = z.object({
  format: z.enum(["csv", "json", "xlsx"]).default("csv"),
});

export const GET = withHandler<{ id: string }>(async (req, { ctx }) => {
  if (ctx.viewer.kind !== "user" && !ctx.adminKey) {
    throw forbidden("Owner session or X-Admin-Key is required");
  }
  parseQuery(req.url, ExportQuerySchema);
  throw notImplemented("GET /api/v1/polls/{id}/export will be implemented in Feature 17");
});
