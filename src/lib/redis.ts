import Redis from "ioredis";
import { env } from "@/config/env";
import { features } from "@/config/features";

const globalForRedis = globalThis as unknown as {
  redis: Redis | undefined;
};

export function createRedisClient(): Redis {
  return new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: 2,
    enableReadyCheck: true,
    lazyConnect: true,
  });
}

export const redis: Redis = globalForRedis.redis ?? createRedisClient();

if (env.NODE_ENV !== "production") {
  globalForRedis.redis = redis;
}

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
    if (redis.status === "wait") {
      await redis.connect();
    }
    const count = await redis.incr(redisKey);
    if (count === 1) {
      await redis.expire(redisKey, params.windowSeconds);
    }
    const ttl = await redis.ttl(redisKey);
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

export interface CachedIdempotencyEntry {
  status: number;
  body: unknown;
}

export async function getIdempotencyResult(
  scope: string,
  key: string,
): Promise<CachedIdempotencyEntry | null> {
  try {
    if (redis.status === "wait") {
      await redis.connect();
    }
    const raw = await redis.get(`idempotency:${scope}:${key}`);
    if (!raw) return null;
    return JSON.parse(raw) as CachedIdempotencyEntry;
  } catch (err) {
    console.warn("Redis idempotency get failed:", err);
    return null;
  }
}

export async function setIdempotencyResult(
  scope: string,
  key: string,
  entry: CachedIdempotencyEntry,
  ttlSeconds = 86_400,
): Promise<void> {
  try {
    if (redis.status === "wait") {
      await redis.connect();
    }
    await redis.set(`idempotency:${scope}:${key}`, JSON.stringify(entry), "EX", ttlSeconds);
  } catch (err) {
    console.warn("Redis idempotency set failed:", err);
  }
}
