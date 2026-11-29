import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { env } from "@/config/env";
import { RateLimitError, toProblemJson, ValidationError } from "@/lib/errors";
import type { RateLimitResult } from "@/lib/redis";

export interface RequestContext {
  requestId: string;
  rateLimit?: RateLimitResult;
}

export function getRequestId(req: NextRequest): string {
  const incoming = req.headers.get("x-request-id")?.trim();
  if (incoming && incoming.length <= 128) {
    return incoming;
  }
  return crypto.randomUUID();
}

export function applyRateLimitHeaders(headers: Headers, rateLimit?: RateLimitResult): void {
  if (!rateLimit) return;
  headers.set("RateLimit-Limit", String(rateLimit.limit));
  headers.set("RateLimit-Remaining", String(rateLimit.remaining));
  headers.set("RateLimit-Reset", String(rateLimit.resetEpochSeconds));
  if (!rateLimit.allowed && rateLimit.retryAfterSeconds > 0) {
    headers.set("Retry-After", String(rateLimit.retryAfterSeconds));
  }
}

export function ok<T>(
  data: T,
  options?: {
    status?: number;
    meta?: Record<string, unknown>;
    requestId?: string;
    rateLimit?: RateLimitResult;
    etag?: string;
    headers?: Record<string, string>;
  },
): NextResponse {
  const headers = new Headers(options?.headers);
  if (options?.requestId) {
    headers.set("X-Request-Id", options.requestId);
  }
  if (options?.etag) {
    headers.set("ETag", options.etag);
  }
  applyRateLimitHeaders(headers, options?.rateLimit);

  const body = options?.meta ? { data, meta: options.meta } : { data };
  return NextResponse.json(body, {
    status: options?.status ?? 200,
    headers,
  });
}

export function computeETag(payload: unknown): string {
  const hash = crypto.createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 24);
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

export function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "127.0.0.1";
}

export function hashVoterIdentity(params: {
  pollId: string;
  voterToken?: string;
  ip: string;
  userAgent: string;
}): string {
  const material = params.voterToken
    ? `token:${params.pollId}:${params.voterToken}`
    : `anon:${params.pollId}:${params.ip}:${params.userAgent}`;

  return crypto.createHmac("sha256", env.VOTER_HASH_SALT).update(material).digest("hex");
}

export async function parseJsonBody<T = unknown>(req: NextRequest): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new ValidationError("Request body must be valid JSON");
  }
}

export type RouteHandler<TParams = Record<string, string>> = (
  req: NextRequest,
  context: { params: Promise<TParams>; ctx: RequestContext },
) => Promise<NextResponse | Response>;

export function withApiHandler<TParams = Record<string, string>>(handler: RouteHandler<TParams>) {
  return async (
    req: NextRequest,
    routeContext: { params: Promise<TParams> },
  ): Promise<NextResponse | Response> => {
    const requestId = getRequestId(req);
    const ctx: RequestContext = { requestId };

    try {
      const response = await handler(req, { params: routeContext.params, ctx });
      response.headers.set("X-Request-Id", requestId);
      applyRateLimitHeaders(response.headers, ctx.rateLimit);
      return response;
    } catch (err) {
      const problem = toProblemJson(err, requestId);
      console.error(
        JSON.stringify({
          level: "error",
          requestId,
          method: req.method,
          path: req.nextUrl.pathname,
          status: problem.status,
          code: problem.code,
          detail: problem.detail,
        }),
      );

      const headers = new Headers({
        "Content-Type": "application/problem+json",
        "X-Request-Id": requestId,
      });
      applyRateLimitHeaders(headers, ctx.rateLimit);
      if (err instanceof RateLimitError) {
        headers.set("Retry-After", String(err.retryAfterSeconds));
      }

      return new NextResponse(JSON.stringify(problem), {
        status: problem.status,
        headers,
      });
    }
  };
}
