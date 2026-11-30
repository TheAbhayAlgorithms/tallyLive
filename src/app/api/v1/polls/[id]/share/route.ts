import { z } from "zod";
import { db } from "@/lib/db";
import { notFound } from "@/lib/errors";
import { parseBody, withHandler } from "@/lib/http";

const ShareEventSchema = z.object({
  target: z.enum(["copy", "native", "whatsapp", "telegram", "x", "linkedin", "email"]),
});

export const POST = withHandler<{ id: string }>(async (req, { params, ctx }) => {
  const { id } = await params;
  const body = await parseBody(req, ShareEventSchema);

  const poll = await db.poll.findFirst({
    where: { OR: [{ id }, { code: id }], deletedAt: null },
    select: { id: true },
  });
  if (!poll) throw notFound("Poll not found", "POLL_NOT_FOUND");

  await db.auditLog.create({
    data: {
      pollId: poll.id,
      actorId: ctx.viewer.kind === "user" ? ctx.viewer.userId : null,
      action: "POLL_SHARED",
      meta: { target: body.target, requestId: ctx.requestId } as object,
    },
  });

  return { status: 201, data: { recorded: true } };
});
