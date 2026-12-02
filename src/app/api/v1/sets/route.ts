import { ok, parseJsonBody, withHandler } from "@/lib/http";
import { createPollSet, listMyPollSets } from "@/modules/sets/service";

export const GET = withHandler(async (_req, { ctx }) => {
  const sets = await listMyPollSets(ctx.viewer);
  return {
    data: sets,
    headers: {
      "Cache-Control": "private, no-cache",
    },
  };
});

export const POST = withHandler(async (req, { ctx }) => {
  const rawBody = await parseJsonBody(req);
  const created = await createPollSet(rawBody, ctx.viewer);
  return ok(created, {
    status: 201,
    requestId: ctx.requestId,
    headers: {
      Location: `/api/v1/sets/${created.id}`,
    },
  });
});
