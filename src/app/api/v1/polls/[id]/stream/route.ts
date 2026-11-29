import { notImplemented } from "@/lib/errors";
import { withHandler } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withHandler<{ id: string }>(async () => {
  throw notImplemented("GET /api/v1/polls/{id}/stream will be implemented in Feature 3");
});
