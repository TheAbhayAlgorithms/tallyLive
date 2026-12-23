import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import type { z } from "zod";
import { env } from "@/config/env";
import { db } from "@/lib/db";
import {
  AppError,
  badRequest,
  forbidden,
  payloadTooLarge,
  toProblemJson,
  unsupportedMediaType,
} from "@/lib/errors";
import { logger } from "@/lib/logger";
import { attachVoterCookie, resolveIdentity, type Viewer } from "./identity";
import { applyRateLimitHeaders, type RateLimitResult } from "./ratelimit";

export * from "./etag";
export * from "./idempotency";
export * from "./identity";
export * from "./pagination";
export * from "./ratelimit";

const MAX_BODY_BYTES = 16 * 1024; // 16 KB
const BODY_METHODS = new Set(["POST", "PATCH", "PUT"]);

export interface RequestContext {
  requestId: string;
  viewer: Viewer;
  adminKey: string | null;
  embedPollId?: string;
  rateLimit?: RateLimitResult;
}

export interface ApiEnvelope<TData = unknown, TMeta = Record<string, unknown>> {
  data: TData;
  meta?: TMeta;
  status?: number;
  headers?: Record<string, string>;
}

export function getRequestId(req: NextRequest): string {
  const incoming = req.headers.get("x-request-id")?.trim();
  if (incoming && incoming.length <= 128) {
    return incoming;
  }
  return crypto.randomUUID();
}

/**
 * Proxy-safe client IP resolution:
 * Only trusts up to TRUSTED_PROXY_COUNT hops from the right of X-Forwarded-For
 * to prevent clients from spoofing arbitrary left-most IPs.
 */
export function getClientIp(req: NextRequest): string {
  const trustedHops = env.TRUSTED_PROXY_COUNT;
  if (trustedHops > 0) {
    const forwarded = req.headers.get("x-forwarded-for");
    if (forwarded) {
      const parts = forwarded
        .split(",")
        .map((part) => part.trim())
        .filter((part) => part.length > 0);
      if (parts.length > 0) {
        const index = Math.max(0, parts.length - trustedHops);
        const picked = parts[index];
        if (picked) return picked;
      }
    }
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "127.0.0.1";
}

/**
 * Daily-rotating salted HMAC-SHA256 hash so raw IPs never hit Redis/DB keys or logs.
 */
export function hashIpAddress(ip: string, date: Date = new Date()): string {
  const daySalt = date.toISOString().slice(0, 10);
  return crypto
    .createHmac("sha256", `${env.VOTER_COOKIE_SECRET}:${daySalt}`)
    .update(ip)
    .digest("hex")
    .slice(0, 24);
}

const SAFE_CSRF_FETCH_SITES = new Set(["same-origin", "same-site", "none"]);

function assertSameOriginCsrf(req: NextRequest): void {
  const secFetchSite = req.headers.get("sec-fetch-site")?.toLowerCase().trim();
  if (secFetchSite && !SAFE_CSRF_FETCH_SITES.has(secFetchSite)) {
    throw forbidden("Cross-site state-changing request rejected");
  }

  const origin = req.headers.get("origin")?.trim();
  if (origin) {
    let originHost: string;
    try {
      originHost = new URL(origin).origin;
    } catch {
      throw forbidden("Invalid Origin header");
    }
    const appOrigin = new URL(env.APP_URL).origin;
    const reqOrigin = req.nextUrl?.origin;
    if (originHost !== appOrigin && originHost !== reqOrigin) {
      throw forbidden("Cross-origin state-changing request rejected");
    }
  }
}

export function ok<TData, TMeta = Record<string, unknown>>(
  data: TData,
  options?: {
    status?: number;
    meta?: TMeta;
    requestId?: string;
    rateLimit?: RateLimitResult;
    headers?: Record<string, string>;
  },
): NextResponse {
  const headers = new Headers(options?.headers);
  if (options?.requestId) {
    headers.set("X-Request-Id", options.requestId);
  }
  applyRateLimitHeaders(headers, options?.rateLimit);

  const body = options?.meta ? { data, meta: options.meta } : { data };
  return NextResponse.json(body, {
    status: options?.status ?? 200,
    headers,
  });
}

export function problem(
  err: unknown,
  requestId: string,
  rateLimit?: RateLimitResult,
): NextResponse {
  const payload = toProblemJson(err, requestId);
  const headers = new Headers({
    "Content-Type": "application/problem+json",
    "X-Request-Id": requestId,
  });
  applyRateLimitHeaders(headers, rateLimit);

  if (err instanceof AppError && err.retryAfterSeconds !== undefined) {
    headers.set("Retry-After", String(err.retryAfterSeconds));
  }

  return new NextResponse(JSON.stringify(payload), {
    status: payload.status,
    headers,
  });
}

export async function readRawJsonBody(req: NextRequest): Promise<string> {
  const contentLength = req.headers.get("content-length");
  if (contentLength && Number(contentLength) > MAX_BODY_BYTES) {
    throw payloadTooLarge();
  }

  const raw = await req.text();
  if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) {
    throw payloadTooLarge();
  }
  return raw;
}

export async function parseJsonBody<T = unknown>(req: NextRequest): Promise<T> {
  const raw = await readRawJsonBody(req);
  if (!raw.trim()) {
    throw badRequest("Request body must not be empty");
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw badRequest("Request body must be valid JSON");
  }
}

export async function parseBody<T extends z.ZodTypeAny>(
  req: NextRequest,
  schema: T,
): Promise<z.infer<T>> {
  const raw = await parseJsonBody(req);
  return schema.parse(raw) as z.infer<T>;
}

export function parseQuery<T extends z.ZodTypeAny>(url: string | URL, schema: T): z.infer<T> {
  const parsedUrl = typeof url === "string" ? new URL(url) : url;
  const queryObj = Object.fromEntries(parsedUrl.searchParams.entries());
  return schema.parse(queryObj) as z.infer<T>;
}

export type HandlerResult = NextResponse | Response | ApiEnvelope;

export type RouteHandler<TParams = Record<string, string>> = (
  req: NextRequest,
  context: { params: Promise<TParams>; ctx: RequestContext },
) => Promise<HandlerResult>;

async function assertEmbedTokenAllowed(
  req: NextRequest,
  paramsPromise: Promise<Record<string, unknown>>,
  embedPollId: string,
): Promise<void> {
  if (!req.nextUrl.pathname.startsWith("/api/v1/polls/")) {
    throw forbidden("Embed token is scoped to a single poll");
  }

  const resolvedParams = await paramsPromise;
  const targetIdOrCode =
    resolvedParams && typeof resolvedParams === "object" && "id" in resolvedParams
      ? resolvedParams.id
      : undefined;

  if (typeof targetIdOrCode !== "string" || targetIdOrCode.length === 0) {
    throw forbidden("Embed token is scoped to a single poll");
  }

  const targetPoll = await db.poll.findFirst({
    where: {
      OR: [{ id: targetIdOrCode }, { code: targetIdOrCode }],
      deletedAt: null,
    },
    select: {
      id: true,
      embedEnabled: true,
    },
  });

  if (!targetPoll || targetPoll.id !== embedPollId) {
    throw forbidden("Embed token is not valid for this poll");
  }

  if (!targetPoll.embedEnabled) {
    throw forbidden("Embedding is not enabled for this poll");
  }
}

export function withHandler<TParams = Record<string, string>>(handler: RouteHandler<TParams>) {
  return async (
    req: NextRequest,
    routeContext: { params: Promise<TParams> },
  ): Promise<NextResponse | Response> => {
    const requestId = getRequestId(req);
    const identity = await resolveIdentity(req);
    const ctx: RequestContext = {
      requestId,
      viewer: identity.viewer,
      adminKey: identity.adminKey,
      embedPollId: identity.embedPollId,
    };

    try {
      const isEmbedTokenIssue = req.nextUrl.pathname.startsWith("/api/v1/embed/token");
      if (identity.embedPollId) {
        await assertEmbedTokenAllowed(
          req,
          routeContext.params as Promise<Record<string, unknown>>,
          identity.embedPollId,
        );
      }

      if (
        (BODY_METHODS.has(req.method) || req.method === "DELETE") &&
        !identity.embedPollId &&
        !isEmbedTokenIssue
      ) {
        assertSameOriginCsrf(req);
      }

      if (BODY_METHODS.has(req.method)) {
        const contentType = req.headers.get("content-type")?.toLowerCase() ?? "";
        const hasBody = req.headers.has("content-length") || req.headers.has("transfer-encoding");
        if (hasBody && !contentType.includes("application/json")) {
          throw unsupportedMediaType();
        }
      }

      const result = await handler(req, { params: routeContext.params, ctx });

      let response: NextResponse | Response;
      if (result instanceof Response) {
        result.headers.set("X-Request-Id", requestId);
        applyRateLimitHeaders(result.headers, ctx.rateLimit);
        response = result;
      } else {
        response = ok(result.data, {
          status: result.status ?? 200,
          meta: result.meta,
          requestId,
          rateLimit: ctx.rateLimit,
          headers: result.headers,
        });
      }

      if (identity.cookieToSet && !req.nextUrl.pathname.startsWith("/api/v1/embed/token")) {
        attachVoterCookie(response, identity.cookieToSet);
      }

      return response;
    } catch (err) {
      const payload = toProblemJson(err, requestId);

      if (payload.status >= 500) {
        logger.error({
          requestId,
          method: req.method,
          path: req.nextUrl.pathname,
          status: payload.status,
          code: payload.code,
          error: err instanceof Error ? err.message : String(err),
        });
      }

      const res = problem(err, requestId, ctx.rateLimit);
      if (identity.cookieToSet) {
        attachVoterCookie(res, identity.cookieToSet);
      }
      return res;
    }
  };
}
