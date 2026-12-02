import { limit as slidingLimit, type RateLimitFailMode } from "@/lib/ratelimit";

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetEpochSeconds: number;
  retryAfterSeconds: number;
}

export async function checkRateLimit(params: {
  key: string;
  limit: number;
  windowSeconds: number;
  failMode?: RateLimitFailMode;
}): Promise<RateLimitResult> {
  const result = await slidingLimit(params.key, {
    limit: params.limit,
    windowSec: params.windowSeconds,
    failMode: params.failMode,
  });

  return {
    allowed: result.allowed,
    limit: result.limit,
    remaining: result.remaining,
    resetEpochSeconds: result.resetAt,
    retryAfterSeconds: result.retryAfterSeconds,
  };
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
