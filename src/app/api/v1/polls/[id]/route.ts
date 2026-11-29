import { auth } from "@/lib/auth";
import { ok, parseJsonBody, withApiHandler } from "@/lib/http";
import { pollService } from "@/modules/polls/service";
import { updatePollSchema } from "@/modules/polls/schema";

export const GET = withApiHandler<{ id: string }>(async (_req, { params, ctx }) => {
  const { id } = await params;
  const poll = await pollService.getPoll(id);
  return ok(poll, { requestId: ctx.requestId });
});

export const PATCH = withApiHandler<{ id: string }>(async (req, { params, ctx }) => {
  const { id } = await params;
  const session = await auth();
  const body = await parseJsonBody(req);
  updatePollSchema.parse(body);

  const updated = await pollService.closePoll(id, session?.user?.id ?? null);
  return ok(updated, { requestId: ctx.requestId });
});
