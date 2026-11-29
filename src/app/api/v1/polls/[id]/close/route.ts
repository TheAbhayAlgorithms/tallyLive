import { forbidden, notImplemented } from "@/lib/errors";
import { withHandler } from "@/lib/http";

export const POST = withHandler<{ id: string }>(async (_req, { ctx }) => {
  if (ctx.viewer.kind !== "user" && !ctx.adminKey) {
    throw forbidden("Owner session or X-Admin-Key is required");
  }
  throw notImplemented("POST /api/v1/polls/{id}/close will be implemented in Feature 5");
});
