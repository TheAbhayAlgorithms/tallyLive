import { db } from "@/lib/db";
import { withHandler } from "@/lib/http";
import { requireUser } from "@/modules/auth/guards";

export const DELETE = withHandler(async (_req, { ctx }) => {
  const { userId } = requireUser(ctx.viewer);

  await db.$transaction(async (tx) => {
    await tx.poll.updateMany({
      where: { ownerId: userId },
      data: { ownerId: null },
    });
    await tx.vote.updateMany({
      where: { userId },
      data: { userId: null },
    });
    await tx.session.deleteMany({ where: { userId } });
    await tx.account.deleteMany({ where: { userId } });
    await tx.user.delete({ where: { id: userId } });
  });

  return new Response(null, { status: 204 });
});
