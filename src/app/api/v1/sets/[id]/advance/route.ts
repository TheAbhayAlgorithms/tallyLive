import { parseJsonBody, withHandler } from "@/lib/http";
import { advancePollSet } from "@/modules/sets/service";

export const POST = withHandler<{ id: string }>(async (req, { params, ctx }) => {
  const { id } = await params;
  const rawBody = await parseJsonBody(req);
  const result = await advancePollSet(id, rawBody, ctx.viewer);
  return {
    data: result,
    headers: {
      "Cache-Control": "private, no-store",
    },
  };
});
