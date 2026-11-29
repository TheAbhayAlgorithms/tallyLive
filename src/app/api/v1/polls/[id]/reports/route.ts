import { z } from "zod";
import { cleanText } from "@/contracts";
import { notImplemented, rateLimited } from "@/lib/errors";
import { checkRateLimit, getClientIp, parseBody, withHandler } from "@/lib/http";

const ReportBodySchema = z.object({
  reason: z.enum(["SPAM", "HARASSMENT", "HATE_SPEECH", "MISINFORMATION", "OTHER"]),
  note: cleanText(1, 500).optional(),
});

export const POST = withHandler<{ id: string }>(async (req, { params, ctx }) => {
  const { id } = await params;
  const ip = getClientIp(req);
  const rl = await checkRateLimit({
    key: `report:${id}:${ip}`,
    limit: 5,
    windowSeconds: 3600,
  });
  ctx.rateLimit = rl;
  if (!rl.allowed) {
    throw rateLimited(rl.retryAfterSeconds);
  }

  await parseBody(req, ReportBodySchema);
  throw notImplemented("POST /api/v1/polls/{id}/reports will be implemented in Feature 18");
});
