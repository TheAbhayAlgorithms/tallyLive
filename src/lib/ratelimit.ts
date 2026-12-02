import crypto from "crypto";
import type Redis from "ioredis";
import { env } from "@/config/env";
import { features } from "@/config/features";
import { logger } from "@/lib/logger";
import { redis } from "@/lib/redis";

export type RateLimitFailMode = "open" | "closed" | "memory";

export interface LimitOptions {
  limit: number;
  windowSec: number;
  failMode?: RateLimitFailMode;
  nowMs?: number;
}

export interface LimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number; // Unix epoch seconds
  retryAfterSeconds: number;
}

/**
 * Atomic Redis ZSET sliding-window Lua script:
 * 1. Prunes entries older than (now - windowMs)
 * 2. Checks current cardinality
 * 3. Adds unique member if under limit & refreshes TTL
 */
const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now_ms = tonumber(ARGV[1])
local window_ms = tonumber(ARGV[2])
local max_req = tonumber(ARGV[3])
local member = ARGV[4]
local window_sec = tonumber(ARGV[5])

redis.call("ZREMRANGEBYSCORE", key, 0, now_ms - window_ms)
local count = redis.call("ZCARD", key)
local oldest = redis.call("ZRANGE", key, 0, 0, "WITHSCORES")
local reset_ms = now_ms + window_ms
if oldest[2] then
  reset_ms = tonumber(oldest[2]) + window_ms
end

if count >= max_req then
  return { 0, 0, reset_ms }
end

redis.call("ZADD", key, now_ms, member)
redis.call("EXPIRE", key, window_sec + 1)
return { 1, max_req - count - 1, reset_ms }
`;

interface InMemoryEntry {
  timestamps: number[];
}

export interface RateLimiterDeps {
  evalLua?: (
    key: string,
    nowMs: number,
    windowMs: number,
    limit: number,
    member: string,
    windowSec: number,
  ) => Promise<[number, number, number]>;
}

const globalMemoryStore = new Map<string, InMemoryEntry>();

export function checkInMemorySlidingWindow(
  store: Map<string, InMemoryEntry>,
  key: string,
  opts: { limit: number; windowSec: number; nowMs?: number },
): LimitResult {
  const nowMs = opts.nowMs ?? Date.now();
  const windowMs = opts.windowSec * 1000;
  const cutoff = nowMs - windowMs;

  const entry = store.get(key) ?? { timestamps: [] };
  entry.timestamps = entry.timestamps.filter((t) => t > cutoff);

  const oldest = entry.timestamps[0];
  const resetMs = oldest !== undefined ? oldest + windowMs : nowMs + windowMs;
  const resetAt = Math.ceil(resetMs / 1000);

  if (entry.timestamps.length >= opts.limit) {
    store.set(key, entry);
    const retryAfterSeconds = Math.max(1, Math.ceil((resetMs - nowMs) / 1000));
    return {
      allowed: false,
      limit: opts.limit,
      remaining: 0,
      resetAt,
      retryAfterSeconds,
    };
  }

  entry.timestamps.push(nowMs);
  store.set(key, entry);
  return {
    allowed: true,
    limit: opts.limit,
    remaining: Math.max(0, opts.limit - entry.timestamps.length),
    resetAt,
    retryAfterSeconds: 0,
  };
}

async function runRedisSlidingWindow(
  client: Redis,
  key: string,
  nowMs: number,
  windowMs: number,
  limitCount: number,
  member: string,
  windowSec: number,
): Promise<[number, number, number]> {
  if (client.status === "wait") {
    await client.connect();
  }
  const raw = (await client.eval(
    SLIDING_WINDOW_LUA,
    1,
    key,
    String(nowMs),
    String(windowMs),
    String(limitCount),
    member,
    String(windowSec),
  )) as [number | string, number | string, number | string];

  return [Number(raw[0]), Number(raw[1]), Number(raw[2])];
}

export function createRateLimiter(customDeps?: RateLimiterDeps) {
  const memoryStore = customDeps ? new Map<string, InMemoryEntry>() : globalMemoryStore;

  return async function limit(key: string, options: LimitOptions): Promise<LimitResult> {
    const nowMs = options.nowMs ?? Date.now();
    const nowSeconds = Math.floor(nowMs / 1000);

    if (!features.rateLimiting) {
      return {
        allowed: true,
        limit: options.limit,
        remaining: options.limit,
        resetAt: nowSeconds + options.windowSec,
        retryAfterSeconds: 0,
      };
    }

    const redisKey = `rl:sw:${key}`;
    const windowMs = options.windowSec * 1000;
    const member = `${nowMs}:${crypto.randomUUID()}`;

    try {
      const [allowedNum, remainingNum, resetMs] = customDeps?.evalLua
        ? await customDeps.evalLua(
            redisKey,
            nowMs,
            windowMs,
            options.limit,
            member,
            options.windowSec,
          )
        : await runRedisSlidingWindow(
            redis,
            redisKey,
            nowMs,
            windowMs,
            options.limit,
            member,
            options.windowSec,
          );

      const allowed = allowedNum === 1;
      const resetAt = Math.ceil(resetMs / 1000);
      const retryAfterSeconds = allowed
        ? 0
        : Math.max(1, Math.ceil((resetMs - nowMs) / 1000));

      return {
        allowed,
        limit: options.limit,
        remaining: Math.max(0, remainingNum),
        resetAt,
        retryAfterSeconds,
      };
    } catch (err) {
      const mode: RateLimitFailMode =
        options.failMode ?? (env.NODE_ENV === "development" ? "memory" : "open");

      logger.warn(
        {
          key: redisKey,
          failMode: mode,
          error: err instanceof Error ? err.message : String(err),
        },
        "Redis rate limiter unavailable; applying fallback policy",
      );

      if (mode === "memory") {
        return checkInMemorySlidingWindow(memoryStore, redisKey, {
          limit: options.limit,
          windowSec: options.windowSec,
          nowMs,
        });
      }

      if (mode === "closed") {
        return {
          allowed: false,
          limit: options.limit,
          remaining: 0,
          resetAt: nowSeconds + options.windowSec,
          retryAfterSeconds: 30,
        };
      }

      // failMode === "open"
      return {
        allowed: true,
        limit: options.limit,
        remaining: options.limit,
        resetAt: nowSeconds + options.windowSec,
        retryAfterSeconds: 0,
      };
    }
  };
}

export const limit = createRateLimiter();
