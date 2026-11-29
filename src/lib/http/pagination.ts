import crypto from "crypto";
import { env } from "@/config/env";
import { badRequest } from "@/lib/errors";

export interface DecodedCursor {
  createdAt: Date;
  id: string;
}

function signPayload(payloadB64: string): string {
  return crypto
    .createHmac("sha256", env.VOTER_COOKIE_SECRET)
    .update(`cursor:${payloadB64}`)
    .digest("base64url")
    .slice(0, 16);
}

export function encodeCursor(input: { createdAt: Date; id: string }): string {
  const payload = JSON.stringify({
    t: input.createdAt.toISOString(),
    id: input.id,
  });
  const b64 = Buffer.from(payload, "utf8").toString("base64url");
  const sig = signPayload(b64);
  return `${b64}.${sig}`;
}

export function decodeCursor(cursor: string): DecodedCursor {
  const parts = cursor.split(".");
  if (parts.length !== 2) {
    throw badRequest("Invalid pagination cursor");
  }

  const [b64, sig] = parts;
  if (!b64 || !sig) {
    throw badRequest("Invalid pagination cursor");
  }

  const expectedSig = signPayload(b64);
  const sigBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");

  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    throw badRequest("Tampered pagination cursor");
  }

  try {
    const parsed = JSON.parse(Buffer.from(b64, "base64url").toString("utf8")) as {
      t?: unknown;
      id?: unknown;
    };
    if (typeof parsed.t !== "string" || typeof parsed.id !== "string" || !parsed.id) {
      throw badRequest("Invalid pagination cursor payload");
    }
    const createdAt = new Date(parsed.t);
    if (Number.isNaN(createdAt.getTime())) {
      throw badRequest("Invalid pagination cursor timestamp");
    }
    return { createdAt, id: parsed.id };
  } catch (err) {
    if (err instanceof Error && err.name === "AppError") {
      throw err;
    }
    throw badRequest("Malformed pagination cursor");
  }
}
