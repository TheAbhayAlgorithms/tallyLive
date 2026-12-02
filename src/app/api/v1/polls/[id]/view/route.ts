import { withHandler } from "@/lib/http";
import { shouldSkipViewTracking } from "@/modules/insights/meta";
import { recordPollView } from "@/modules/insights/service";

export const POST = withHandler<{ id: string }>(async (req, { params, ctx }) => {
  const { id } = await params;
  if (shouldSkipViewTracking(req.headers)) {
    return {
      data: { counted: false, reason: "PRIVACY_HEADER" },
      headers: { "Cache-Control": "no-store" },
    };
  }

  const viewerKey =
    ctx.viewer.kind === "user" ? ctx.viewer.userId : ctx.viewer.voterId;
  const result = await recordPollView(id, viewerKey);

  return {
    data: result,
    headers: { "Cache-Control": "no-store" },
  };
});
