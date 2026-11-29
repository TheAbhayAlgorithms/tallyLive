import { describe, expect, it } from "vitest";
import { parseEnv } from "@/config/env";

describe("env validation", () => {
  it("parses valid environment variables", () => {
    const parsed = parseEnv({
      NODE_ENV: "test",
      DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/pollpulse",
      REDIS_URL: "redis://127.0.0.1:6379",
      AUTH_SECRET: "1234567890abcdef",
      VOTER_COOKIE_SECRET: "1234567890abcdef",
      APP_URL: "http://localhost:3000",
      REALTIME_DRIVER: "sse",
      RATE_LIMIT_ENABLED: "true",
    });

    expect(parsed.RATE_LIMIT_ENABLED).toBe(true);
    expect(parsed.REALTIME_DRIVER).toBe("sse");
  });

  it("throws a readable error listing every missing or invalid variable", () => {
    expect(() =>
      parseEnv({
        NODE_ENV: "test",
        DATABASE_URL: "",
        APP_URL: "not-a-url",
      }),
    ).toThrowError(/Invalid environment configuration:[\s\S]*DATABASE_URL[\s\S]*REDIS_URL[\s\S]*AUTH_SECRET[\s\S]*VOTER_COOKIE_SECRET[\s\S]*APP_URL/);
  });
});
