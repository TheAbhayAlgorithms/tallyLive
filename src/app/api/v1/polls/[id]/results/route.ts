import { notImplemented } from "@/lib/errors";
import { withHandler } from "@/lib/http";

export const GET = withHandler<{ id: string }>(async () => {
  throw notImplemented("GET /api/v1/polls/{id}/results will be implemented in Feature 2/7");
});
