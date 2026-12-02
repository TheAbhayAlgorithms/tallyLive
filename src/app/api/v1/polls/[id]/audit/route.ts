import { withHandler } from "@/lib/http";
import { pollService } from "@/modules/polls/service";

export const GET = withHandler<{ id: string }>(async (_req, { params, ctx }) => {
  const { id } = await params;
  const logs = await pollService.listPollAuditLogs(id, ctx.viewer, ctx.adminKey);
  return {
    data: logs,
    headers: {
      "Cache-Control": "private, no-cache",
    },
  };
});
