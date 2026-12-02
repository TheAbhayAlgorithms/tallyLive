import { z } from "zod";
import { RATE_LIMIT_POLICIES } from "@/config/limits";
import { cleanText } from "@/contracts";
import { notImplemented, rateLimited } from "@/lib/errors";
import { checkRateLimit, getClientIp, hashIpAddress, parseBody, withHandler } from "@/lib/http";

const ReportBodySchema = z.object({
  reason: z.enum(["SPAM", "HARASSMENT", "HATE_SPEECH", "MISINFORMATION", "OTHER"]),
  note: cleanText(1, 500).optional(),
});

export const POST = withHandler<{ id: string }>(async (req, { params, ctx }) => {
  const { id } = await params;
  const voterKey = ctx.viewer.kind === "user" ? ctx.viewer.userId : ctx.viewer.voterId;
  const ipHash = hashIpAddress(getClientIp(req));
  const rl = await checkRateLimit({
    key: `report:${id}:${voterKey}:${ipHash}`,
    limit: RATE_LIMIT_POLICIES.reportPerVoter.limit,
    windowSeconds: RATE_LIMIT_POLICIES.reportPerVoter.windowSec,
    failMode: "open",
  });
  ctx.rateLimit = rl;
  if (!rl.allowed) {
    throw rateLimited(rl.retryAfterSeconds);
  }

  await parseBody(req, ReportBodySchema);
  throw notImplemented("POST /api/v1/polls/{id}/reports will be implemented in Feature 18");
});
