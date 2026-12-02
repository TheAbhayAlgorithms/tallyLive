import { z } from "zod";
import { env } from "@/config/env";
import { RATE_LIMIT_POLICIES } from "@/config/limits";
import {
  CreatePollInputSchema,
  CursorSchema,
  DashboardSortSchema,
  DashboardStatusFilterSchema,
  LimitSchema,
} from "@/contracts";
import {
  checkBotUserAgentHeuristics,
  checkHoneypotAndSubmitTiming,
  verifyTurnstileIfEnabled,
} from "@/lib/abuse";
import { badRequest, rateLimited, unauthorized } from "@/lib/errors";
import {
  checkRateLimit,
  extractIdempotencyKey,
  getClientIp,
  hashIpAddress,
  ok,
  parseQuery,
  readRawJsonBody,
  runWithIdempotency,
  withHandler,
} from "@/lib/http";
import { pollService } from "@/modules/polls/service";

const ListPollsQuerySchema = z.object({
  cursor: CursorSchema.optional(),
  limit: LimitSchema.optional(),
  status: DashboardStatusFilterSchema.optional(),
  sort: DashboardSortSchema.optional(),
  q: z.string().max(200).optional(),
});

export const GET = withHandler(async (req, { ctx }) => {
  if (ctx.viewer.kind !== "user") {
    throw unauthorized("Sign in to list your polls");
  }
  const query = parseQuery(req.url, ListPollsQuerySchema);

  const limit = Math.min(Math.max(query.limit ?? 20, 1), 100);
  const result = await pollService.listMyPolls(ctx.viewer, {
    status: query.status,
    q: query.q,
    sort: query.sort,
    limit,
    cursor: query.cursor,
  });

  return ok(result.items, {
    requestId: ctx.requestId,
    meta: {
      nextCursor: result.nextCursor,
      limit,
      summary: result.summary,
    },
    headers: {
      "Cache-Control": "private, no-cache",
    },
  });
});

export const POST = withHandler(async (req, { ctx }) => {
  checkBotUserAgentHeuristics(req, ctx.requestId);
  const ip = getClientIp(req);
  const ipHash = hashIpAddress(ip);
  const policy =
    ctx.viewer.kind === "user"
      ? RATE_LIMIT_POLICIES.createPollAuthenticated
      : RATE_LIMIT_POLICIES.createPollAnonymous;
  const viewerKey =
    ctx.viewer.kind === "user"
      ? `create-poll:user:${ctx.viewer.userId}`
      : `create-poll:anon:${ipHash}:${ctx.viewer.voterId}`;

  const rl = await checkRateLimit({
    key: viewerKey,
    limit: policy.limit,
    windowSeconds: policy.windowSec,
    failMode: env.NODE_ENV === "production" ? "closed" : "memory",
  });
  ctx.rateLimit = rl;
  if (!rl.allowed) {
    throw rateLimited(rl.retryAfterSeconds);
  }

  const idempotencyKey = extractIdempotencyKey(req);
  const rawBody = await readRawJsonBody(req);
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawBody);
  } catch {
    throw badRequest("Request body must be valid JSON");
  }

  checkHoneypotAndSubmitTiming(parsedJson, ctx.requestId);
  if (ctx.viewer.kind !== "user" && parsedJson && typeof parsedJson === "object") {
    const token = (parsedJson as Record<string, unknown>).turnstileToken;
    await verifyTurnstileIfEnabled({ token, ip, requestId: ctx.requestId });
  }

  const input = CreatePollInputSchema.parse(parsedJson);

  const scope =
    ctx.viewer.kind === "user"
      ? `create-poll:${ctx.viewer.userId}`
      : `create-poll:${ctx.viewer.voterId}`;

  const result = await runWithIdempotency({
    key: idempotencyKey,
    scope,
    rawBody,
    execute: async () => {
      const created = await pollService.createPoll(input, ctx.viewer, {
        requestId: ctx.requestId,
      });
      return { status: 201, body: created };
    },
  });

  const headers: Record<string, string> = {
    Location: `/api/v1/polls/${result.body.id}`,
  };
  if (result.replayed) {
    headers["Idempotent-Replay"] = "true";
  }

  return ok(result.body, {
    status: result.status,
    requestId: ctx.requestId,
    rateLimit: rl,
    headers,
  });
});
