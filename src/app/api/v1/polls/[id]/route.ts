import { forbidden, notImplemented } from "@/lib/errors";
import {
  cacheControlForViewerSpecific,
  computeStrongETag,
  isIfNoneMatchHit,
  notModifiedResponse,
  parseJsonBody,
  withHandler,
} from "@/lib/http";
import { pollService } from "@/modules/polls/service";
import { voteService } from "@/modules/votes/service";

export const GET = withHandler<{ id: string }>(async (req, { params, ctx }) => {
  const { id } = await params;
  const { poll, isOwner, version } = await voteService.getPollForViewer(
    id,
    ctx.viewer,
    ctx.adminKey,
  );

  const etag = computeStrongETag({
    version,
    totalVotes: poll.totalVotes,
    status: poll.status,
  });
  const cacheControl = cacheControlForViewerSpecific();

  if (isIfNoneMatchHit(req, etag)) {
    return notModifiedResponse(etag, cacheControl, ctx.requestId);
  }

  return {
    data: poll,
    headers: {
      ETag: etag,
      "Cache-Control": cacheControl,
      Vary: "Cookie",
      "X-Results-Scope": isOwner ? "owner" : "viewer",
    },
  };
});

export const PATCH = withHandler<{ id: string }>(async (req, { params, ctx }) => {
  const { id } = await params;
  const rawBody = await parseJsonBody(req);
  const updated = await pollService.updatePoll(
    id,
    rawBody,
    ctx.viewer,
    ctx.adminKey,
    ctx.requestId,
  );
  return { data: updated };
});

export const DELETE = withHandler<{ id: string }>(async (_req, { ctx }) => {
  if (ctx.viewer.kind !== "user" && !ctx.adminKey) {
    throw forbidden("Owner session or X-Admin-Key is required");
  }
  throw notImplemented("DELETE /api/v1/polls/{id} will be implemented in Feature 20");
});
