import { env } from "./env";

export const features = {
  rateLimiting: env.RATE_LIMIT_ENABLED,
  realtimeDriver: env.REALTIME_DRIVER,
  sseLiveUpdates: env.REALTIME_DRIVER === "sse",
} as const;

export type FeatureFlags = typeof features;
