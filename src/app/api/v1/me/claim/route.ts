import { z } from "zod";
import { PollCodeSchema } from "@/contracts";
import { db } from "@/lib/db";
import { parseBody, withHandler } from "@/lib/http";
import { requireUser, verifyAdminKeyConstantTime } from "@/modules/auth/guards";

const ClaimBodySchema = z.object({
  claims: z
    .array(
      z.object({
        code: PollCodeSchema,
        adminKey: z.string().min(1),
      }),
    )
    .min(1)
    .max(50),
});

export const POST = withHandler(async (req, { ctx }) => {
  const { userId } = requireUser(ctx.viewer);
  const body = await parseBody(req, ClaimBodySchema);

  const claimedCodes: string[] = [];

  for (const claim of body.claims) {
    const poll = await db.poll.findFirst({
      where: {
        code: claim.code,
        deletedAt: null,
        ownerId: null,
      },
      select: { id: true, code: true, adminKeyHash: true },
    });

    if (!poll || !verifyAdminKeyConstantTime(claim.adminKey, poll.adminKeyHash)) {
      continue;
    }

    await db.$transaction(async (tx) => {
      await tx.poll.update({
        where: { id: poll.id },
        data: {
          ownerId: userId,
          adminKeyHash: null,
        },
      });
      await tx.auditLog.create({
        data: {
          pollId: poll.id,
          actorId: userId,
          action: "POLL_CLAIMED",
          meta: { requestId: ctx.requestId } as object,
        },
      });
    });

    claimedCodes.push(poll.code);
  }

  return { data: { claimedCodes } };
});
