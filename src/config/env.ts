import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://postgres:postgres@localhost:5432/pollpulse?schema=public"),
  REDIS_URL: z.string().min(1).default("redis://127.0.0.1:6379"),
  AUTH_SECRET: z.string().min(16).default("pollpulse-dev-secret-change-in-production"),
  VOTER_HASH_SALT: z.string().min(8).default("pollpulse-dev-voter-salt"),
  FEATURE_QR_CODE_SHARING: z.enum(["true", "false"]).default("true"),
  FEATURE_SSE_LIVE_UPDATES: z.enum(["true", "false"]).default("true"),
  FEATURE_RATE_LIMITING: z.enum(["true", "false"]).default("true"),
  FEATURE_OPENAPI_DOCS: z.enum(["true", "false"]).default("true"),
  FEATURE_ANONYMOUS_POLL_CREATION: z.enum(["true", "false"]).default("true"),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    console.error("Invalid environment variables:", parsed.error.flatten().fieldErrors);
    throw new Error("Invalid environment variables");
  }
  return parsed.data;
}

export const env = loadEnv();
