import { z } from "zod";

export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  REDIS_URL: z.string().min(1, "REDIS_URL is required"),
  AUTH_SECRET: z.string().min(16, "AUTH_SECRET must be at least 16 characters"),
  AUTH_GITHUB_ID: z.string().optional().default(""),
  AUTH_GITHUB_SECRET: z.string().optional().default(""),
  AUTH_GOOGLE_ID: z.string().optional().default(""),
  AUTH_GOOGLE_SECRET: z.string().optional().default(""),
  VOTER_COOKIE_SECRET: z.string().min(16, "VOTER_COOKIE_SECRET must be at least 16 characters"),
  VOTER_COOKIE_SECRET_PREVIOUS: z.string().optional().default(""),
  APP_URL: z.string().url("APP_URL must be a valid URL"),
  REALTIME_DRIVER: z.enum(["sse", "supabase", "pusher"]).default("sse"),
  RATE_LIMIT_ENABLED: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  TRUSTED_PROXY_COUNT: z.coerce.number().int().min(0).max(10).default(1),
  TURNSTILE_SITE_KEY: z.string().optional().default(""),
  TURNSTILE_SECRET_KEY: z.string().optional().default(""),
  MIN_FORM_SUBMIT_MS: z.coerce.number().int().min(0).max(60_000).default(50),
  FEATURE_ROUNDS: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  FEATURE_EMBEDS: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  FEATURE_STRICT_VOTING: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(rawEnv: Record<string, string | undefined> = process.env): Env {
  const normalizedEnv: Record<string, string | undefined> = { ...rawEnv };
  if (!normalizedEnv.APP_URL && normalizedEnv.VERCEL_URL) {
    normalizedEnv.APP_URL = `https://${normalizedEnv.VERCEL_URL}`;
  }

  const parsed = envSchema.safeParse(normalizedEnv);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `  - ${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${details}`);
  }
  return parsed.data;
}

function loadEnv(): Env {
  if (process.env.NEXT_PHASE === "phase-production-build") {
    return parseEnv({
      ...process.env,
      DATABASE_URL:
        process.env.DATABASE_URL ?? "postgresql://build:build@localhost:5432/pollpulse",
      REDIS_URL: process.env.REDIS_URL ?? "redis://localhost:6379",
      AUTH_SECRET: process.env.AUTH_SECRET ?? "build-placeholder-auth-secret-32chars",
      VOTER_COOKIE_SECRET:
        process.env.VOTER_COOKIE_SECRET ?? "build-placeholder-cookie-secret-32c",
      APP_URL:
        process.env.APP_URL ??
        (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000"),
    });
  }
  return parseEnv();
}

export const env: Env = loadEnv();
