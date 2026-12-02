import crypto from "crypto";
import { z } from "zod";
import {
  isIfNoneMatchHit,
  notModifiedResponse,
  ok,
  parseJsonBody,
  withHandler,
  parseQuery,
} from "@/lib/http";
import { createMyTemplate, listPublicTemplates } from "@/modules/templates/service";

const TemplatesQuerySchema = z.object({
  category: z.string().max(40).optional(),
  q: z.string().max(120).optional(),
});

export const GET = withHandler(async (req, { ctx }) => {
  const query = parseQuery(req.url, TemplatesQuerySchema);
  const templates = await listPublicTemplates(query);

  const hash = crypto
    .createHash("sha256")
    .update(JSON.stringify(templates.map((t) => `${t.id}:${t.slug}`)))
    .digest("base64url")
    .slice(0, 16);
  const etag = `W/"tpl-${hash}"`;
  const cacheControl = "public, max-age=3600, s-maxage=3600, stale-while-revalidate=600";

  if (isIfNoneMatchHit(req, etag)) {
    return notModifiedResponse(etag, cacheControl, ctx.requestId);
  }

  return {
    data: templates,
    headers: {
      ETag: etag,
      "Cache-Control": cacheControl,
    },
  };
});

export const POST = withHandler(async (req, { ctx }) => {
  const rawBody = await parseJsonBody(req);
  const created = await createMyTemplate(rawBody, ctx.viewer);

  return ok(created, {
    status: 201,
    requestId: ctx.requestId,
    headers: {
      Location: `/api/v1/templates/${created.id}`,
    },
  });
});
