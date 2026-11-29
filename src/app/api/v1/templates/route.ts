import { z } from "zod";
import { notImplemented } from "@/lib/errors";
import { parseQuery, withHandler } from "@/lib/http";

const TemplatesQuerySchema = z.object({
  category: z.string().optional(),
  q: z.string().optional(),
});

export const GET = withHandler(async (req) => {
  parseQuery(req.url, TemplatesQuerySchema);
  throw notImplemented("GET /api/v1/templates will be implemented in Feature 17");
});
