import { UpdatePollInputSchema } from "@/contracts";
import { forbidden, notImplemented } from "@/lib/errors";
import { parseBody, withHandler } from "@/lib/http";

export const GET = withHandler<{ id: string }>(async () => {
  throw notImplemented("GET /api/v1/polls/{id} will be implemented in Feature 2");
});

export const PATCH = withHandler<{ id: string }>(async (req, { ctx }) => {
  if (ctx.viewer.kind !== "user" && !ctx.adminKey) {
    throw forbidden("Owner session or X-Admin-Key is required");
  }
  await parseBody(req, UpdatePollInputSchema);
  throw notImplemented("PATCH /api/v1/polls/{id} will be implemented in Feature 5/20");
});

export const DELETE = withHandler<{ id: string }>(async (_req, { ctx }) => {
  if (ctx.viewer.kind !== "user" && !ctx.adminKey) {
    throw forbidden("Owner session or X-Admin-Key is required");
  }
  throw notImplemented("DELETE /api/v1/polls/{id} will be implemented in Feature 20");
});
