import { z } from "zod";
import type Redis from "ioredis";
import { createRedisClient, redis } from "@/lib/redis";

export const pollResultsPayloadSchema = z.object({
  pollId: z.string(),
  slug: z.string(),
  status: z.enum(["OPEN", "CLOSED"]),
  totalVotes: z.number().int().nonnegative(),
  updatedAt: z.string(),
  options: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      position: z.number().int(),
      voteCount: z.number().int().nonnegative(),
      percentage: z.number().min(0).max(100),
    }),
  ),
});

export type PollResultsPayload = z.infer<typeof pollResultsPayloadSchema>;

export const realtimeEventSchema = z.object({
  type: z.enum(["poll.updated", "poll.closed"]),
  payload: pollResultsPayloadSchema,
});

export type RealtimeEvent = z.infer<typeof realtimeEventSchema>;

export type Unsubscribe = () => Promise<void> | void;

export interface RealtimeAdapter {
  publish(channel: string, event: RealtimeEvent): Promise<void>;
  subscribe(channel: string, onEvent: (event: RealtimeEvent) => void): Promise<Unsubscribe>;
}

export class RedisRealtimeAdapter implements RealtimeAdapter {
  private readonly pub: Redis;

  constructor(publisher: Redis = redis) {
    this.pub = publisher;
  }

  async publish(channel: string, event: RealtimeEvent): Promise<void> {
    try {
      if (this.pub.status === "wait") {
        await this.pub.connect();
      }
      await this.pub.publish(channel, JSON.stringify(event));
    } catch (err) {
      console.error("Failed to publish realtime event:", err);
    }
  }

  async subscribe(channel: string, onEvent: (event: RealtimeEvent) => void): Promise<Unsubscribe> {
    const sub = createRedisClient();
    await sub.connect();
    await sub.subscribe(channel);

    const listener = (msgChannel: string, message: string) => {
      if (msgChannel !== channel) return;
      try {
        const parsed = realtimeEventSchema.safeParse(JSON.parse(message));
        if (parsed.success) {
          onEvent(parsed.data);
        }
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
