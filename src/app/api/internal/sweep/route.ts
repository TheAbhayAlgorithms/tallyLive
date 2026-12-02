import crypto from "crypto";
import type { NextRequest } from "next/server";
import { env } from "@/config/env";
import { unauthorized } from "@/lib/errors";
import { withHandler } from "@/lib/http";
import { sweepExpiredPolls } from "@/modules/polls/service";
import { processDueRoundTransitions } from "@/modules/rounds/service";

function verifySweepSecret(req: NextRequest): void {
  const expected = process.env.CRON_SECRET ?? env.AUTH_SECRET;
  const headerSecret =
    req.headers.get("x-cron-secret")?.trim() ??
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ??
    "";

  const a = Buffer.from(headerSecret, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw unauthorized("Invalid sweep secret");
  }
}

export const POST = withHandler(async (req) => {
  verifySweepSecret(req);
  const now = new Date();
  const [result, roundsTransitioned] = await Promise.all([
    sweepExpiredPolls(now),
    processDueRoundTransitions(now),
  ]);
  return { data: { ...result, roundsTransitioned } };
});

export const GET = withHandler(async (req) => {
  verifySweepSecret(req);
  const now = new Date();
  const [result, roundsTransitioned] = await Promise.all([
    sweepExpiredPolls(now),
    processDueRoundTransitions(now),
  ]);
  return { data: { ...result, roundsTransitioned } };
});
