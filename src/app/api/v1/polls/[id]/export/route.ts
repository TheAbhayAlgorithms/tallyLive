import { z } from "zod";
import { RATE_LIMIT_POLICIES } from "@/config/limits";
import { forbidden, notImplemented, rateLimited } from "@/lib/errors";
import { checkRateLimit, getClientIp, hashIpAddress, parseQuery, withHandler } from "@/lib/http";

const ExportQuerySchema = z.object({
  format: z.enum(["csv", "json", "xlsx"]).default("csv"),
});

export const GET = withHandler<{ id: string }>(async (req, { params, ctx }) => {
  if (ctx.viewer.kind !== "user" && !ctx.adminKey) {
    throw forbidden("Owner session or X-Admin-Key is required");
  }
  const { id } = await params;
  const actorKey =
    ctx.viewer.kind === "user" ? ctx.viewer.userId : hashIpAddress(getClientIp(req));
  const rl = await checkRateLimit({
    key: `export:${id}:${actorKey}`,
    limit: RATE_LIMIT_POLICIES.exportPerOwner.limit,
    windowSeconds: RATE_LIMIT_POLICIES.exportPerOwner.windowSec,
    failMode: "open",
  });
  ctx.rateLimit = rl;
  if (!rl.allowed) {
    throw rateLimited(rl.retryAfterSeconds);
  }
  parseQuery(req.url, ExportQuerySchema);
  throw notImplemented("GET /api/v1/polls/{id}/export will be implemented in Feature 17");
});
