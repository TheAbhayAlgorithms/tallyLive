import { env } from "./env";

export const features = {
  qrCodeSharing: env.FEATURE_QR_CODE_SHARING === "true",
  sseLiveUpdates: env.FEATURE_SSE_LIVE_UPDATES === "true",
  rateLimiting: env.FEATURE_RATE_LIMITING === "true",
  openApiDocs: env.FEATURE_OPENAPI_DOCS === "true",
  anonymousPollCreation: env.FEATURE_ANONYMOUS_POLL_CREATION === "true",
} as const;

export type FeatureFlags = typeof features;
