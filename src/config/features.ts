import { env } from "./env";

export const features = {
  rateLimiting: env.RATE_LIMIT_ENABLED,
  realtimeDriver: env.REALTIME_DRIVER,
  sseLiveUpdates: env.REALTIME_DRIVER === "sse",
  turnstile: Boolean(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY),
  rounds: env.FEATURE_ROUNDS,
  embeds: env.FEATURE_EMBEDS,
  strictVoting: env.FEATURE_STRICT_VOTING,
} as const;

export type FeatureFlags = typeof features;
