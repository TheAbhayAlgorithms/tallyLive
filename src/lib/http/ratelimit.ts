import { features } from "@/config/features";
import { redisStore } from "@/lib/redis";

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
}): Promise<RateLimitResult> {
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (!features.rateLimiting) {
    return {
      allowed: true,
      limit: params.limit,
      remaining: params.limit,
      resetEpochSeconds: nowSeconds + params.windowSeconds,
      retryAfterSeconds: 0,
    };
  }

  const redisKey = `ratelimit:${params.key}`;
  try {
    const count = await redisStore.incr(redisKey);
    if (count === 1) {
      await redisStore.expire(redisKey, params.windowSeconds);
    }
    const ttl = await redisStore.ttl(redisKey);
    const effectiveTtl = ttl > 0 ? ttl : params.windowSeconds;
    const resetEpochSeconds = nowSeconds + effectiveTtl;
    const remaining = Math.max(0, params.limit - count);

    return {
      allowed: count <= params.limit,
      limit: params.limit,
      remaining,
      resetEpochSeconds,
      retryAfterSeconds: count <= params.limit ? 0 : effectiveTtl,
    };
  } catch (err) {
    console.warn("Redis rate limit check failed, failing open:", err);
    return {
      allowed: true,
      limit: params.limit,
      remaining: params.limit,
      resetEpochSeconds: nowSeconds + params.windowSeconds,
      retryAfterSeconds: 0,
    };
  }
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
