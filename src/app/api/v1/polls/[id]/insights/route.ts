import { z } from "zod";
import { IsoDateSchema } from "@/contracts";
import { forbidden } from "@/lib/errors";
import { parseQuery, withHandler } from "@/lib/http";
import { getPollInsights } from "@/modules/insights/service";

const InsightsQuerySchema = z.object({
  granularity: z.enum(["minute", "hour", "day"]).default("hour"),
  from: IsoDateSchema.optional(),
  to: IsoDateSchema.optional(),
});

export const GET = withHandler<{ id: string }>(async (req, { params, ctx }) => {
  if (ctx.viewer.kind !== "user" && !ctx.adminKey) {
    throw forbidden("Owner session or X-Admin-Key is required");
  }
  const { id } = await params;
  const { granularity, from, to } = parseQuery(req.url, InsightsQuerySchema);
  const insights = await getPollInsights({
    idOrCode: id,
    granularity,
    from,
    to,
    viewer: ctx.viewer,
    adminKey: ctx.adminKey,
  });

  return {
    data: insights,
    headers: {
      "Cache-Control": "private, max-age=10",
      "X-Results-Scope": "owner",
    },
  };
});
