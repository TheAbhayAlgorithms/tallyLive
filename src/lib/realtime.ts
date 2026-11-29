import type Redis from "ioredis";
import { createRedisClient, redis } from "@/lib/redis";

export type Unsubscribe = () => Promise<void> | void;

export interface RealtimeAdapter {
  publish<T = unknown>(channel: string, event: T): Promise<void>;
  subscribe<T = unknown>(channel: string, onEvent: (event: T) => void): Promise<Unsubscribe>;
}

export class RedisRealtimeAdapter implements RealtimeAdapter {
  private readonly pub: Redis;

  constructor(publisher: Redis = redis) {
    this.pub = publisher;
  }

  async publish<T = unknown>(channel: string, event: T): Promise<void> {
    if (this.pub.status === "wait") {
      await this.pub.connect();
    }
    await this.pub.publish(channel, JSON.stringify(event));
  }

  async subscribe<T = unknown>(channel: string, onEvent: (event: T) => void): Promise<Unsubscribe> {
    const sub = createRedisClient();
    await sub.connect();
    await sub.subscribe(channel);

    const listener = (msgChannel: string, message: string) => {
      if (msgChannel !== channel) return;
      try {
        onEvent(JSON.parse(message) as T);
      } catch (err) {
        console.warn("Malformed realtime message:", err);
      }
    };

    sub.on("message", listener);

    return async () => {
      sub.off("message", listener);
      try {
        await sub.unsubscribe(channel);
      } catch {
        // Ignore unsubscribe errors during teardown
      }
      sub.disconnect();
    };
  }
}

const globalForRealtime = globalThis as unknown as {
  realtimeAdapter: RealtimeAdapter | undefined;
};

export function getRealtimeAdapter(): RealtimeAdapter {
  if (!globalForRealtime.realtimeAdapter) {
    globalForRealtime.realtimeAdapter = new RedisRealtimeAdapter(redis);
  }
  return globalForRealtime.realtimeAdapter;
}
