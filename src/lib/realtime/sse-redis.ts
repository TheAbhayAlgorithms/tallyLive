import type Redis from "ioredis";
import { SseEventSchema } from "@/contracts";
import { createRedisClient, redis } from "@/lib/redis";
import type {
  PresenceAdapter,
  RealtimeAdapter,
  RealtimeEvent,
  RealtimeHandler,
  Unsubscribe,
} from "./types";

const PRESENCE_TTL_SECONDS = 3600;

export class SseRedisAdapter implements RealtimeAdapter {
  private readonly pub: Redis;
  private sub: Redis | null = null;
  private subConnectPromise: Promise<Redis> | null = null;
  private readonly listeners = new Map<string, Set<RealtimeHandler>>();

  public readonly presence: PresenceAdapter;

  constructor(publisher: Redis = redis) {
    this.pub = publisher;
    this.presence = {
      join: async (channel, clientId) => {
        try {
          if (this.pub.status === "wait") await this.pub.connect();
          const key = `presence:${channel}`;
          await this.pub.sadd(key, clientId);
          await this.pub.expire(key, PRESENCE_TTL_SECONDS);
          return await this.pub.scard(key);
        } catch {
          return 1;
        }
      },
      leave: async (channel, clientId) => {
        try {
          if (this.pub.status === "wait") await this.pub.connect();
          const key = `presence:${channel}`;
          await this.pub.srem(key, clientId);
          return await this.pub.scard(key);
        } catch {
          return 0;
        }
      },
      count: async (channel) => {
        try {
          if (this.pub.status === "wait") await this.pub.connect();
          return await this.pub.scard(`presence:${channel}`);
        } catch {
          return 0;
        }
      },
    };
  }

  private async getSubscriber(): Promise<Redis> {
    if (this.sub && (this.sub.status === "ready" || this.sub.status === "connect")) {
      return this.sub;
    }
    if (this.subConnectPromise) {
      return this.subConnectPromise;
    }

    this.subConnectPromise = (async () => {
      const client = createRedisClient();
      await client.connect();
      client.on("message", (channel, rawMessage) => {
        const handlers = this.listeners.get(channel);
        if (!handlers || handlers.size === 0) return;

        try {
          const parsed = SseEventSchema.safeParse(JSON.parse(rawMessage));
          if (!parsed.success) return;
          for (const handler of handlers) {
            try {
              handler(parsed.data);
            } catch {
              // Isolate subscriber handler errors
            }
          }
        } catch {
          // Ignore malformed JSON payloads
        }
      });
      this.sub = client;
      this.subConnectPromise = null;
      return client;
    })();

    return this.subConnectPromise;
  }

  async publish(channel: string, event: RealtimeEvent): Promise<void> {
    if (this.pub.status === "wait") {
      await this.pub.connect();
    }
    await this.pub.publish(channel, JSON.stringify(event));
  }

  async subscribe(channel: string, handler: RealtimeHandler): Promise<Unsubscribe> {
    let channelSet = this.listeners.get(channel);
    const isFirstLocalSubscriber = !channelSet || channelSet.size === 0;

    if (!channelSet) {
      channelSet = new Set();
      this.listeners.set(channel, channelSet);
    }
    channelSet.add(handler);

    if (isFirstLocalSubscriber) {
      const sub = await this.getSubscriber();
      await sub.subscribe(channel);
    }

    return async () => {
      const set = this.listeners.get(channel);
      if (!set) return;
      set.delete(handler);
      if (set.size === 0) {
        this.listeners.delete(channel);
        if (this.sub && this.sub.status === "ready") {
          await this.sub.unsubscribe(channel).catch(() => {});
        }
      }
    };
  }
}
