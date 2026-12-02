import { NextResponse } from "next/server";
import { z } from "zod";
import { RATE_LIMIT_POLICIES } from "@/config/limits";
import { forbidden, rateLimited } from "@/lib/errors";
import { checkRateLimit, getClientIp, hashIpAddress, parseQuery, withHandler } from "@/lib/http";
import { buildPollExportResponsePayload } from "@/modules/export/service";

const ExportQuerySchema = z.object({
  format: z.enum(["csv", "json", "xlsx"]).default("csv"),
  scope: z.enum(["summary", "raw"]).default("raw"),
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

  const { format, scope } = parseQuery(req.url, ExportQuerySchema);
  const payload = await buildPollExportResponsePayload({
    idOrCode: id,
    format,
    scope,
    viewer: ctx.viewer,
    adminKey: ctx.adminKey,
  });

  const headers: Record<string, string> = {
    "Content-Type": payload.contentType,
    "Content-Disposition": `attachment; filename="${payload.filename}"`,
    "Cache-Control": "private, no-store",
    "X-Results-Scope": "owner",
    "X-Request-Id": ctx.requestId,
  };

  if (payload.body instanceof ReadableStream) {
    return new NextResponse(payload.body, {
      status: 200,
      headers,
    });
  }

  return new NextResponse(Buffer.from(payload.body), {
    status: 200,
    headers,
  });
});
