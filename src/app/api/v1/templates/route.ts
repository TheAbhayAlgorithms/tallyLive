import { z } from "zod";
import { parseQuery, withHandler } from "@/lib/http";
import { listPublicTemplates } from "@/modules/polls/service";

const TemplatesQuerySchema = z.object({
  category: z.string().optional(),
  q: z.string().optional(),
});

export const GET = withHandler(async (req) => {
  const query = parseQuery(req.url, TemplatesQuerySchema);
  const templates = await listPublicTemplates(query);

  return {
    data: templates,
    headers: {
      "Cache-Control": "public, max-age=3600",
    },
  };
});
