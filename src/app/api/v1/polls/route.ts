import { z } from "zod";
import {
  CreatePollInputSchema,
  CursorSchema,
  DashboardSortSchema,
  DashboardStatusFilterSchema,
  LimitSchema,
} from "@/contracts";
import { badRequest, rateLimited, unauthorized } from "@/lib/errors";
import {
  checkRateLimit,
  extractIdempotencyKey,
  getClientIp,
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
  const ip = getClientIp(req);
  const viewerKey =
    ctx.viewer.kind === "user"
      ? `create-poll:user:${ctx.viewer.userId}`
      : `create-poll:anon:${ip}:${ctx.viewer.voterId}`;
  const rl = await checkRateLimit({
    key: viewerKey,
    limit: ctx.viewer.kind === "user" ? 30 : 5,
    windowSeconds: 3600,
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
