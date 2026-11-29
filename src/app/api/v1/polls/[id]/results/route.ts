import {
  cacheControlForPublicAlways,
  cacheControlForViewerSpecific,
  computeStrongETag,
  isIfNoneMatchHit,
  notModifiedResponse,
  withHandler,
} from "@/lib/http";
import { voteService } from "@/modules/votes/service";

export const GET = withHandler<{ id: string }>(async (req, { params, ctx }) => {
  const { id } = await params;
  const { snapshot, isOwner, isPublicAlways } = await voteService.getPollResults(
    id,
    ctx.viewer,
    ctx.adminKey,
  );

  const etag = computeStrongETag({
    version: snapshot.version,
    totalVotes: snapshot.totalVotes,
    status: snapshot.status,
  });

  const cacheControl = isPublicAlways
    ? cacheControlForPublicAlways()
    : cacheControlForViewerSpecific();

  if (isIfNoneMatchHit(req, etag)) {
    return notModifiedResponse(etag, cacheControl, ctx.requestId);
  }

  return {
    data: snapshot,
    headers: {
      ETag: etag,
      "Cache-Control": cacheControl,
      ...(!isPublicAlways ? { Vary: "Cookie" } : {}),
      "X-Results-Scope": isOwner ? "owner" : "viewer",
    },
  };
});
