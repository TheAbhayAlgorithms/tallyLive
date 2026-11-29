import { RateLimitError } from "@/lib/errors";
import { getClientIp, ok, parseJsonBody, withApiHandler } from "@/lib/http";
import { checkRateLimit } from "@/lib/redis";
import { authService } from "@/modules/auth/service";

export const POST = withApiHandler(async (req, { ctx }) => {
  const ip = getClientIp(req);
  const rl = await checkRateLimit({
    key: `register:${ip}`,
    limit: 10,
    windowSeconds: 60,
  });
  ctx.rateLimit = rl;
  if (!rl.allowed) {
    throw new RateLimitError(rl.retryAfterSeconds);
  }

  const body = await parseJsonBody(req);
  const profile = await authService.register(body);

  return ok(profile, {
    status: 201,
    requestId: ctx.requestId,
    rateLimit: rl,
  });
});
