import { z } from "zod";
import { parseBody, withHandler } from "@/lib/http";
import { voteService } from "@/modules/votes/service";

const ModerateAnswerSchema = z.object({
  hidden: z.boolean(),
});

export const PATCH = withHandler<{ id: string; answerId: string }>(
  async (req, { params, ctx }) => {
    const { id, answerId } = await params;
    const body = await parseBody(req, ModerateAnswerSchema);
    const result = await voteService.moderateFreeTextAnswer(
      id,
      answerId,
      body.hidden,
      ctx.viewer,
      ctx.adminKey,
    );
    return {
      data: result,
      headers: {
        "Cache-Control": "private, no-store",
      },
    };
  },
);
