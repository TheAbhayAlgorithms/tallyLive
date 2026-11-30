import { CastVoteInputSchema } from "@/contracts";
import { badRequest, rateLimited } from "@/lib/errors";
import {
  checkRateLimit,
  extractIdempotencyKey,
  getClientIp,
  ok,
  readRawJsonBody,
  runWithIdempotency,
  withHandler,
} from "@/lib/http";
import { voteService } from "@/modules/votes/service";

export const POST = withHandler<{ id: string }>(async (req, { params, ctx }) => {
  const receivedAt = new Date();
  const { id } = await params;
  const ip = getClientIp(req);
  const voterKey = ctx.viewer.kind === "user" ? ctx.viewer.userId : ctx.viewer.voterId;

  const voterRl = await checkRateLimit({
    key: `vote:voter:${id}:${voterKey}`,
    limit: 30,
    windowSeconds: 60,
  });
  ctx.rateLimit = voterRl;
  if (!voterRl.allowed) {
    throw rateLimited(voterRl.retryAfterSeconds);
  }

  const ipRl = await checkRateLimit({
    key: `vote:ip:${id}:${ip}`,
    limit: 300,
    windowSeconds: 60,
  });
  if (!ipRl.allowed) {
    ctx.rateLimit = ipRl;
    throw rateLimited(ipRl.retryAfterSeconds);
  }

  const idempotencyKey = extractIdempotencyKey(req);
  const rawBody = await readRawJsonBody(req);
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawBody);
  } catch {
    throw badRequest("Request body must be valid JSON");
  }
  const input = CastVoteInputSchema.parse(parsedJson);

  const result = await runWithIdempotency({
    key: idempotencyKey,
    scope: `vote:${id}:${voterKey}`,
    rawBody,
    execute: async () => {
      const receipt = await voteService.castVote(id, input, ctx.viewer, {
        ip,
        userAgent: req.headers.get("user-agent") ?? "unknown",
        requestId: ctx.requestId,
        receivedAt,
      });
      return { status: 201, body: receipt };
    },
  });

  return ok(result.body, {
    status: result.status,
    requestId: ctx.requestId,
    rateLimit: voterRl,
    headers: result.replayed ? { "Idempotent-Replay": "true" } : undefined,
  });
});
