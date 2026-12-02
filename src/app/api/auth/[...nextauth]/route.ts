import { NextRequest } from "next/server";
import { RATE_LIMIT_POLICIES } from "@/config/limits";
import { handlers } from "@/lib/auth";
import { checkRateLimit, getClientIp, hashIpAddress, problem } from "@/lib/http";
import { rateLimited } from "@/lib/errors";

export const { GET } = handlers;

export async function POST(req: NextRequest) {
  const ipHash = hashIpAddress(getClientIp(req));
  const rl = await checkRateLimit({
    key: `nextauth:ip:${ipHash}`,
    limit: RATE_LIMIT_POLICIES.authPerIp.limit,
    windowSeconds: RATE_LIMIT_POLICIES.authPerIp.windowSec,
    failMode: "open",
  });
  if (!rl.allowed) {
    return problem(rateLimited(rl.retryAfterSeconds), crypto.randomUUID(), rl);
  }
  return handlers.POST(req);
}
