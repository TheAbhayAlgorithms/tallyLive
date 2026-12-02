import { z } from "zod";
import { parseQuery, withHandler } from "@/lib/http";
import { listAdminReports } from "@/modules/moderation/service";

const AdminReportsQuerySchema = z.object({
  status: z.enum(["OPEN", "REVIEWED", "ACTIONED"]).optional(),
});

export const GET = withHandler(async (req, { ctx }) => {
  const query = parseQuery(req.url, AdminReportsQuerySchema);
  const reports = await listAdminReports(ctx.viewer, query.status);
  return {
    data: reports,
    headers: { "Cache-Control": "private, no-store" },
  };
});
