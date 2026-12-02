import crypto from "crypto";
import type { NextRequest, NextResponse } from "next/server";
import { env } from "@/config/env";
import { auth } from "@/lib/auth";
import { verifyEmbedToken } from "@/modules/embed/token";

export const VOTER_COOKIE_NAME = "pp_voter";
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

export type Viewer =
  | { kind: "user"; userId: string }
  | { kind: "anonymous"; voterId: string };

export interface ResolvedIdentity {
  viewer: Viewer;
  adminKey: string | null;
  cookieToSet: string | null;
  embedPollId?: string;
}

function signVoterToken(token: string, secret: string = env.VOTER_COOKIE_SECRET): string {
  return crypto
    .createHmac("sha256", secret)
    .update(`voter:${token}`)
    .digest("base64url")
    .slice(0, 22);
}

function matchesSignature(token: string, sig: string, secret: string): boolean {
  const expected = signVoterToken(token, secret);
  const sigBuf = Buffer.from(sig, "utf8");
  const expBuf = Buffer.from(expected, "utf8");
  return sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);
}

export function verifySignedVoterCookie(cookieValue: string): string | null {
  const parts = cookieValue.split(".");
  if (parts.length !== 2) return null;
  const [token, sig] = parts;
  if (!token || !sig) return null;

  if (matchesSignature(token, sig, env.VOTER_COOKIE_SECRET)) {
    return token;
  }

  // Dual-key support for zero-downtime secret rotation
  if (
    env.VOTER_COOKIE_SECRET_PREVIOUS.length >= 16 &&
    matchesSignature(token, sig, env.VOTER_COOKIE_SECRET_PREVIOUS)
  ) {
    return token;
  }

  return null;
}

export function createSignedVoterCookie(): { token: string; signedValue: string } {
  const token = crypto.randomBytes(16).toString("hex");
  const sig = signVoterToken(token);
  return { token, signedValue: `${token}.${sig}` };
}

export function getAdminKey(req: NextRequest): string | null {
  const raw = req.headers.get("x-admin-key")?.trim();
  return raw && raw.length > 0 ? raw : null;
}

export async function resolveIdentity(req: NextRequest): Promise<ResolvedIdentity> {
  const adminKey = getAdminKey(req);

  const authz = req.headers.get("authorization");
  if (authz && authz.startsWith("Bearer ")) {
    const embed = verifyEmbedToken(authz.slice(7).trim());
    if (embed) {
      return {
        viewer: {
          kind: "anonymous",
          voterId: `embed:${embed.pollId}:${embed.nonce}`,
        },
        adminKey,
        cookieToSet: null,
        embedPollId: embed.pollId,
      };
    }
  }

  const session = await auth();

  if (session?.user?.id) {
    return {
      viewer: { kind: "user", userId: session.user.id },
      adminKey,
      cookieToSet: null,
    };
  }

  const existingCookie = req.cookies.get(VOTER_COOKIE_NAME)?.value;
  if (existingCookie) {
    const verifiedToken = verifySignedVoterCookie(existingCookie);
    if (verifiedToken) {
      return {
        viewer: { kind: "anonymous", voterId: verifiedToken },
        adminKey,
        cookieToSet: null,
      };
    }
  }

  const created = createSignedVoterCookie();
  return {
    viewer: { kind: "anonymous", voterId: created.token },
    adminKey,
    cookieToSet: created.signedValue,
  };
}

export function attachVoterCookie(res: Response | NextResponse, signedValue: string): void {
  if ("cookies" in res && typeof res.cookies?.set === "function") {
    res.cookies.set(VOTER_COOKIE_NAME, signedValue, {
      httpOnly: true,
      sameSite: "lax",
      secure: env.APP_URL.startsWith("https://"),
      path: "/",
      maxAge: ONE_YEAR_SECONDS,
    });
  }
}
