import { NextResponse } from "next/server";
import { withHandler } from "@/lib/http";
import { deleteMyTemplate } from "@/modules/templates/service";

export const DELETE = withHandler<{ id: string }>(async (_req, { params, ctx }) => {
  const { id } = await params;
  await deleteMyTemplate(id, ctx.viewer);
  return new NextResponse(null, {
    status: 204,
    headers: {
      "X-Request-Id": ctx.requestId,
    },
  });
});
