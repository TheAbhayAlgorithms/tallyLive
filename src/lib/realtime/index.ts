import { env } from "@/config/env";
import { redis } from "@/lib/redis";
import { SseRedisAdapter } from "./sse-redis";
import { PusherAdapter, SupabaseAdapter } from "./stubs";
import type { RealtimeAdapter } from "./types";

export * from "./types";
export { SseRedisAdapter } from "./sse-redis";
export { PusherAdapter, SupabaseAdapter } from "./stubs";

const globalForRealtime = globalThis as unknown as {
  realtimeAdapter: RealtimeAdapter | undefined;
};

export function getRealtimeAdapter(): RealtimeAdapter {
  if (!globalForRealtime.realtimeAdapter) {
    if (env.REALTIME_DRIVER === "supabase") {
      globalForRealtime.realtimeAdapter = new SupabaseAdapter();
    } else if (env.REALTIME_DRIVER === "pusher") {
      globalForRealtime.realtimeAdapter = new PusherAdapter();
    } else {
      globalForRealtime.realtimeAdapter = new SseRedisAdapter(redis);
    }
  }
  return globalForRealtime.realtimeAdapter;
}
