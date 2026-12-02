import crypto from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { env } from "@/config/env";
import { RATE_LIMIT_POLICIES } from "@/config/limits";
import { cleanText } from "@/contracts";
import { db } from "@/lib/db";
import { rateLimited } from "@/lib/errors";
import {
  checkRateLimit,
  getClientIp,
  hashIpAddress,
  parseBody,
  withHandler,
} from "@/lib/http";

const EmailSignInSchema = z.object({
  email: z.string().trim().email().max(255),
  name: cleanText(1, 80).optional(),
});

export const POST = withHandler(async (req, { ctx }) => {
  const ipHash = hashIpAddress(getClientIp(req));
  const rl = await checkRateLimit({
    key: `auth:ip:${ipHash}`,
    limit: RATE_LIMIT_POLICIES.authPerIp.limit,
    windowSeconds: RATE_LIMIT_POLICIES.authPerIp.windowSec,
    failMode: "open",
  });
  ctx.rateLimit = rl;
  if (!rl.allowed) {
    throw rateLimited(rl.retryAfterSeconds);
  }

  const body = await parseBody(req, EmailSignInSchema);
  const email = body.email.toLowerCase();

  const user = await db.user.upsert({
    where: { email },
    update: body.name ? { name: body.name } : {},
    create: {
      email,
      name: body.name ?? email.split("@")[0] ?? "Creator",
    },
    select: { id: true, email: true, name: true },
  });

  const sessionToken = crypto.randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

  await db.session.create({
    data: {
      sessionToken,
      userId: user.id,
      expires,
    },
  });

  const isHttps = env.APP_URL.startsWith("https://");
  const cookieName = isHttps ? "__Secure-authjs.session-token" : "authjs.session-token";

  const res = NextResponse.json(
    { data: { id: user.id, name: user.name } },
    { status: 200, headers: { "X-Request-Id": ctx.requestId } },
  );

  res.cookies.set(cookieName, sessionToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    expires,
  });

  return res;
});
