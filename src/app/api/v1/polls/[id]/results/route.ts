import { NextResponse } from "next/server";
import { computeETag, isIfNoneMatchHit, ok, withApiHandler } from "@/lib/http";
import { pollService } from "@/modules/polls/service";

export const GET = withApiHandler<{ id: string }>(async (req, { params, ctx }) => {
  const { id } = await params;
  const results = await pollService.getPollResults(id);
  const etag = computeETag(results);

  if (isIfNoneMatchHit(req, etag)) {
    return new NextResponse(null, {
      status: 304,
      headers: {
        ETag: etag,
        "X-Request-Id": ctx.requestId,
        "Cache-Control": "no-cache",
      },
    });
  }

  return ok(results, {
    requestId: ctx.requestId,
    etag,
    headers: {
      "Cache-Control": "no-cache",
    },
  });
});
