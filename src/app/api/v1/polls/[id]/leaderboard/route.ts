import { withHandler } from "@/lib/http";
import { getPollLeaderboard } from "@/modules/rounds/service";

export const GET = withHandler<{ id: string }>(async (_req, { params, ctx }) => {
  const { id } = await params;
  const leaderboard = await getPollLeaderboard(id, ctx.viewer);
  return {
    data: leaderboard,
    headers: {
      "Cache-Control": "private, no-store",
    },
  };
});
