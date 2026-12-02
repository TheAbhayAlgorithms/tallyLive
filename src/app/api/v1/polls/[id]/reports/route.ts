import { RATE_LIMIT_POLICIES } from "@/config/limits";
import { rateLimited } from "@/lib/errors";
import {
  checkRateLimit,
  getClientIp,
  hashIpAddress,
  ok,
  parseJsonBody,
  withHandler,
} from "@/lib/http";
import { submitPollReport } from "@/modules/moderation/service";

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

  const rawBody = await parseJsonBody(req);
  const result = await submitPollReport(id, rawBody, ctx.viewer);

  return ok(result, {
    status: result.duplicate ? 200 : 201,
    requestId: ctx.requestId,
    rateLimit: rl,
  });
});
