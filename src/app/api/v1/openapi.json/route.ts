import { NextResponse } from "next/server";
import { features } from "@/config/features";
import { NotFoundError } from "@/lib/errors";
import { withApiHandler } from "@/lib/http";
import { buildOpenApiDocument } from "@/lib/openapi";

export const GET = withApiHandler(async (_req, { ctx }) => {
  if (!features.openApiDocs) {
    throw new NotFoundError("OpenAPI documentation is disabled");
  }

  const doc = buildOpenApiDocument();
  return NextResponse.json(doc, {
    status: 200,
    headers: {
      "X-Request-Id": ctx.requestId,
      "Cache-Control": "public, max-age=60",
    },
  });
});
