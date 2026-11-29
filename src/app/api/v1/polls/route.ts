import { auth } from "@/lib/auth";
import { RateLimitError } from "@/lib/errors";
import { getClientIp, ok, parseJsonBody, withApiHandler } from "@/lib/http";
import { checkRateLimit, getIdempotencyResult, setIdempotencyResult } from "@/lib/redis";
import { pollService } from "@/modules/polls/service";

export const GET = withApiHandler(async (req, { ctx }) => {
  const session = await auth();
  const creatorId = session?.user?.id ?? null;

  const limitParam = req.nextUrl.searchParams.get("limit");
  const cursorParam = req.nextUrl.searchParams.get("cursor");

  const result = await pollService.listCreatorPolls(creatorId, {
    ...(limitParam !== null ? { limit: limitParam } : {}),
    ...(cursorParam !== null ? { cursor: cursorParam } : {}),
  });

  return ok(result.items, {
    meta: result.meta,
    requestId: ctx.requestId,
  });
});

export const POST = withApiHandler(async (req, { ctx }) => {
  const ip = getClientIp(req);
  const rl = await checkRateLimit({
    key: `create-poll:${ip}`,
    limit: 20,
    windowSeconds: 60,
  });
  ctx.rateLimit = rl;
  if (!rl.allowed) {
    throw new RateLimitError(rl.retryAfterSeconds);
  }

  const session = await auth();
  const creatorId = session?.user?.id ?? null;
  const idempotencyKey = req.headers.get("idempotency-key")?.trim() || null;

  if (idempotencyKey) {
    const scope = `create-poll:${creatorId ?? ip}`;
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
  const poll = await pollService.createPoll(body, creatorId);

  if (idempotencyKey) {
    const scope = `create-poll:${creatorId ?? ip}`;
    await setIdempotencyResult(scope, idempotencyKey, { status: 201, body: poll });
  }

  return ok(poll, {
    status: 201,
    requestId: ctx.requestId,
    rateLimit: rl,
  });
});
