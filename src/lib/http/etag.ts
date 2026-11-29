import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";

export function computeStrongETag(parts: {
  version: number;
  totalVotes: number | null;
  status: string;
}): string {
  const raw = `${parts.version}:${parts.totalVotes ?? "hidden"}:${parts.status}`;
  const hash = crypto.createHash("sha256").update(raw).digest("hex").slice(0, 24);
  return `"${hash}"`;
}

export function isIfNoneMatchHit(req: NextRequest, etag: string): boolean {
  const header = req.headers.get("if-none-match");
  if (!header) return false;
  return header
    .split(",")
    .map((v) => v.trim())
    .some((tag) => tag === etag || tag === "*");
}

export function cacheControlForPublicAlways(): string {
  return "public, s-maxage=1, stale-while-revalidate=5";
}

export function cacheControlForViewerSpecific(): string {
  return "private, max-age=0, must-revalidate";
}

export function notModifiedResponse(
  etag: string,
  cacheControl: string,
  requestId: string,
): NextResponse {
  return new NextResponse(null, {
    status: 304,
    headers: {
      ETag: etag,
      "Cache-Control": cacheControl,
      "X-Request-Id": requestId,
    },
  });
}
