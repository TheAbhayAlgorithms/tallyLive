import { NextResponse } from "next/server";
import { withHandler } from "@/lib/http";
import { buildOpenApiDocument } from "@/lib/openapi";

export const GET = withHandler(async (_req, { ctx }) => {
  const document = buildOpenApiDocument();
  return NextResponse.json(document, {
    status: 200,
    headers: {
      "X-Request-Id": ctx.requestId,
      "Cache-Control": "public, max-age=60",
    },
  });
});
