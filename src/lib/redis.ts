import Redis from "ioredis";
import { env } from "@/config/env";

export interface RedisStore {
  ping(): Promise<string>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
  incr(key: string): Promise<number>;
  expire(key: string, ttlSeconds: number): Promise<void>;
  ttl(key: string): Promise<number>;
}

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

async function ensureConnected(client: Redis): Promise<void> {
  if (client.status === "wait") {
    await client.connect();
  }
}

export const redisStore: RedisStore = {
  async ping() {
    await ensureConnected(redis);
    return redis.ping();
  },
  async get(key) {
    await ensureConnected(redis);
    return redis.get(key);
  },
  async set(key, value, ttlSeconds) {
    await ensureConnected(redis);
    if (ttlSeconds !== undefined) {
      await redis.set(key, value, "EX", ttlSeconds);
    } else {
      await redis.set(key, value);
    }
  },
  async incr(key) {
    await ensureConnected(redis);
    return redis.incr(key);
  },
  async expire(key, ttlSeconds) {
    await ensureConnected(redis);
    await redis.expire(key, ttlSeconds);
  },
  async ttl(key) {
    await ensureConnected(redis);
    return redis.ttl(key);
  },
};
