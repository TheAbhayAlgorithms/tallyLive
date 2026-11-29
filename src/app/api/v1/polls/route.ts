import { z } from "zod";
import { CreatePollInputSchema, CursorSchema, LimitSchema, PollStatusSchema } from "@/contracts";
import { notImplemented, unauthorized } from "@/lib/errors";
import {
  decodeCursor,
  extractIdempotencyKey,
  parseBody,
  parseQuery,
  withHandler,
} from "@/lib/http";

const ListPollsQuerySchema = z.object({
  cursor: CursorSchema.optional(),
  limit: LimitSchema.optional(),
  status: PollStatusSchema.optional(),
});

export const GET = withHandler(async (req, { ctx }) => {
  if (ctx.viewer.kind !== "user") {
    throw unauthorized("Sign in to list your polls");
  }
  const query = parseQuery(req.url, ListPollsQuerySchema);
  if (query.cursor) {
    decodeCursor(query.cursor);
  }
  throw notImplemented("GET /api/v1/polls will be implemented in Feature 20");
});

export const POST = withHandler(async (req) => {
  extractIdempotencyKey(req);
  await parseBody(req, CreatePollInputSchema);
  throw notImplemented("POST /api/v1/polls will be implemented in Feature 1");
});
