import { withHandler } from "@/lib/http";
import { endRoundEarly } from "@/modules/rounds/service";

export const POST = withHandler<{ roundId: string }>(async (_req, { params, ctx }) => {
  const { roundId } = await params;
  const revealed = await endRoundEarly(roundId, ctx.viewer, ctx.adminKey);
  return {
    data: revealed,
    headers: {
      "Cache-Control": "private, no-store",
    },
  };
});
