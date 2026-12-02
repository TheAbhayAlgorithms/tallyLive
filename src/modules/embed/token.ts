import crypto from "crypto";
import { env } from "@/config/env";

const EMBED_TOKEN_TTL_SEC = 24 * 60 * 60;

export interface EmbedTokenPayload {
  pollId: string;
  nonce: string;
  exp: number;
}

function signEmbedPayload(encoded: string, secret: string): string {
  return crypto
    .createHmac("sha256", secret)
    .update(`embed:${encoded}`)
    .digest("base64url");
}

/**
 * Creates a short-lived (24h) HMAC-signed token bound to a specific pollId and random nonce
 * for third-party iframe voting when third-party cookies are blocked.
 */
export function createEmbedToken(
  pollId: string,
  nowMs: number = Date.now(),
): { token: string; expiresAt: string } {
  const exp = Math.floor(nowMs / 1000) + EMBED_TOKEN_TTL_SEC;
  const nonce = crypto.randomBytes(16).toString("hex");
  const payload: EmbedTokenPayload = { pollId, nonce, exp };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = signEmbedPayload(encoded, env.VOTER_COOKIE_SECRET);
  return {
    token: `${encoded}.${sig}`,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

/**
 * Verifies an embed Bearer token and checks expiry. Returns null if invalid or expired.
 */
export function verifyEmbedToken(
  token: string,
  nowMs: number = Date.now(),
): EmbedTokenPayload | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const secrets = [env.VOTER_COOKIE_SECRET];
  if (env.VOTER_COOKIE_SECRET_PREVIOUS.length >= 16) {
    secrets.push(env.VOTER_COOKIE_SECRET_PREVIOUS);
  }

  let sigValid = false;
  const sigBuf = Buffer.from(sig, "utf8");
  for (const secret of secrets) {
    const expected = signEmbedPayload(encoded, secret);
    const expBuf = Buffer.from(expected, "utf8");
    if (sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf)) {
      sigValid = true;
      break;
    }
  }
  if (!sigValid) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8"),
    ) as Partial<EmbedTokenPayload>;
    if (
      typeof parsed.pollId !== "string" ||
      typeof parsed.nonce !== "string" ||
      typeof parsed.exp !== "number"
    ) {
      return null;
    }
    if (parsed.exp < Math.floor(nowMs / 1000)) {
      return null;
    }
    return {
      pollId: parsed.pollId,
      nonce: parsed.nonce,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

/**
 * Checks if an incoming Origin is allowed by a poll's `allowedOrigins` list.
 * Empty list means any origin (*) is allowed when `embedEnabled` is true.
 */
export function isOriginAllowedForEmbed(
  originHeader: string | null,
  allowedOrigins: string[],
): boolean {
  if (allowedOrigins.length === 0) return true;
  if (!originHeader) return false;
  try {
    const incoming = new URL(originHeader).origin;
    return allowedOrigins.some((allowed) => {
      if (allowed === "*") return true;
      try {
        return new URL(allowed).origin === incoming;
      } catch {
        return allowed.trim() === incoming;
      }
    });
  } catch {
    return false;
  }
}
