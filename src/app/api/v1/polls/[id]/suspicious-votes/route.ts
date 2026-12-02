import { withHandler } from "@/lib/http";
import { markSuspiciousVotes } from "@/modules/moderation/service";

export const POST = withHandler<{ id: string }>(async (_req, { params, ctx }) => {
  const { id } = await params;
  const result = await markSuspiciousVotes(id, ctx.viewer, ctx.adminKey);
  return {
    data: result,
    headers: { "Cache-Control": "private, no-store" },
  };
});
