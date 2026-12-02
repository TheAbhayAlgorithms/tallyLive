import { withHandler } from "@/lib/http";
import { listMyTemplates } from "@/modules/templates/service";

export const GET = withHandler(async (_req, { ctx }) => {
  const templates = await listMyTemplates(ctx.viewer);
  return {
    data: templates,
    headers: {
      "Cache-Control": "private, no-cache",
    },
  };
});
