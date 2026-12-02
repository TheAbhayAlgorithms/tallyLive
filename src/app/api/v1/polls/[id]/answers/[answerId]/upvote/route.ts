import { withHandler } from "@/lib/http";
import { voteService } from "@/modules/votes/service";

export const POST = withHandler<{ id: string; answerId: string }>(
  async (_req, { params, ctx }) => {
    const { id, answerId } = await params;
    const result = await voteService.upvoteFreeTextAnswer(id, answerId, ctx.viewer);
    return {
      data: result,
      headers: {
        "Cache-Control": "private, no-store",
      },
    };
  },
);
