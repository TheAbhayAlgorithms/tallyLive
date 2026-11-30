import crypto from "crypto";
import { env } from "@/config/env";
import { db } from "@/lib/db";
import { withHandler } from "@/lib/http";
import { hashAdminKey, requireOwnerOrAdminKey } from "@/modules/auth/guards";

export const POST = withHandler<{ id: string }>(async (_req, { params, ctx }) => {
  const { id } = await params;
  const poll = await requireOwnerOrAdminKey(id, ctx.viewer, ctx.adminKey);

  const newAdminKey = crypto.randomBytes(32).toString("base64url");
  const newHash = hashAdminKey(newAdminKey);

  await db.$transaction(async (tx) => {
    await tx.poll.update({
      where: { id: poll.id },
      data: {
        adminKeyHash: newHash,
        version: { increment: 1 },
      },
    });

    await tx.auditLog.create({
      data: {
        pollId: poll.id,
        actorId: ctx.viewer.kind === "user" ? ctx.viewer.userId : null,
        action: "ADMIN_KEY_ROTATED",
        meta: { requestId: ctx.requestId } as object,
      },
    });
  });

  return {
    data: {
      adminKey: newAdminKey,
      adminUrl: `${env.APP_URL.replace(/\/+$/, "")}/p/${poll.code}/admin#key=${newAdminKey}`,
    },
  };
});
