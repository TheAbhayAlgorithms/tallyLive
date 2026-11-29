import { CastVoteInputSchema } from "@/contracts";
import { notImplemented } from "@/lib/errors";
import { extractIdempotencyKey, parseBody, withHandler } from "@/lib/http";

export const POST = withHandler<{ id: string }>(async (req) => {
  extractIdempotencyKey(req);
  await parseBody(req, CastVoteInputSchema);
  throw notImplemented("POST /api/v1/polls/{id}/votes will be implemented in Feature 2");
});
