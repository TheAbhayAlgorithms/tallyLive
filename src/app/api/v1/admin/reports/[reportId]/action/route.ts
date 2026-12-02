import { parseJsonBody, withHandler } from "@/lib/http";
import { actionAdminReport } from "@/modules/moderation/service";

export const POST = withHandler<{ reportId: string }>(
  async (req, { params, ctx }) => {
    const { reportId } = await params;
    const rawBody = await parseJsonBody(req);
    const result = await actionAdminReport(reportId, rawBody, ctx.viewer);
    return {
      data: result,
      headers: { "Cache-Control": "private, no-store" },
    };
  },
);
