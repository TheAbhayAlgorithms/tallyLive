import { z } from "zod";
import { RATE_LIMIT_POLICIES } from "@/config/limits";
import { db } from "@/lib/db";
import { forbidden, gone, notFound, rateLimited } from "@/lib/errors";
import { checkRateLimit, getClientIp, hashIpAddress, parseBody, withHandler } from "@/lib/http";
import { PollIdSchema } from "@/modules/common/schema";
import { createEmbedToken, isOriginAllowedForEmbed } from "@/modules/embed/token";

const EmbedTokenRequestSchema = z.object({
  pollId: PollIdSchema,
});

export const POST = withHandler(async (req, { ctx }) => {
  const ipHash = hashIpAddress(getClientIp(req));
  const rl = await checkRateLimit({
    key: `embed-token:ip:${ipHash}`,
    limit: RATE_LIMIT_POLICIES.embedTokenPerIp.limit,
    windowSeconds: RATE_LIMIT_POLICIES.embedTokenPerIp.windowSec,
    failMode: "open",
  });
  ctx.rateLimit = rl;
  if (!rl.allowed) {
    throw rateLimited(rl.retryAfterSeconds);
  }

  const { pollId } = await parseBody(req, EmbedTokenRequestSchema);

  const poll = await db.poll.findUnique({
    where: { id: pollId },
    select: {
      id: true,
      deletedAt: true,
      embedEnabled: true,
      allowedOrigins: true,
    },
  });

  if (!poll) {
    throw notFound("Poll not found", "POLL_NOT_FOUND");
  }
  if (poll.deletedAt) {
    throw gone("Poll has been deleted");
  }
  if (!poll.embedEnabled) {
    throw forbidden("Embedding is not enabled for this poll");
  }

  const origin = req.headers.get("origin");
  if (origin && !isOriginAllowedForEmbed(origin, poll.allowedOrigins)) {
    throw forbidden("This origin is not allowed to embed this poll");
  }

  const issued = createEmbedToken(poll.id);
  return {
    data: issued,
    headers: {
      "Cache-Control": "no-store",
      ...(poll.allowedOrigins.length === 0
        ? { "Access-Control-Allow-Origin": "*" }
        : origin
          ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" }
          : {}),
    },
  };
});
