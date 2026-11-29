import crypto from "crypto";
import { RateLimitError } from "@/lib/errors";
import {
  getClientIp,
  hashVoterIdentity,
  ok,
  parseJsonBody,
  withApiHandler,
} from "@/lib/http";
import { checkRateLimit, getIdempotencyResult, setIdempotencyResult } from "@/lib/redis";
import { voteService } from "@/modules/votes/service";

const VOTER_COOKIE_NAME = "pp_voter";

export const POST = withApiHandler<{ id: string }>(async (req, { params, ctx }) => {
  const { id } = await params;
  const ip = getClientIp(req);
  const userAgent = req.headers.get("user-agent") ?? "unknown";

  const rl = await checkRateLimit({
    key: `vote:${id}:${ip}`,
    limit: 30,
    windowSeconds: 60,
  });
  ctx.rateLimit = rl;
  if (!rl.allowed) {
    throw new RateLimitError(rl.retryAfterSeconds);
  }

  let voterToken = req.cookies.get(VOTER_COOKIE_NAME)?.value;
  let shouldSetCookie = false;
  if (!voterToken) {
    voterToken = crypto.randomUUID();
    shouldSetCookie = true;
  }

  const voterHash = hashVoterIdentity({
    pollId: id,
    voterToken,
    ip,
    userAgent,
  });

  const idempotencyKey = req.headers.get("idempotency-key")?.trim() || null;
  if (idempotencyKey) {
    const scope = `vote:${id}:${voterHash}`;
    const cached = await getIdempotencyResult(scope, idempotencyKey);
    if (cached) {
      return ok(cached.body, {
        status: cached.status,
        requestId: ctx.requestId,
        rateLimit: rl,
      });
    }
  }

  const body = await parseJsonBody(req);
  const receipt = await voteService.castVote({
    pollIdOrSlug: id,
    rawInput: body,
    voterHash,
    idempotencyKey,
  });

  if (idempotencyKey) {
    const scope = `vote:${id}:${voterHash}`;
    await setIdempotencyResult(scope, idempotencyKey, { status: 201, body: receipt });
  }

  const response = ok(receipt, {
    status: 201,
    requestId: ctx.requestId,
    rateLimit: rl,
  });

  if (shouldSetCookie) {
    response.cookies.set(VOTER_COOKIE_NAME, voterToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
  }

  return response;
});
