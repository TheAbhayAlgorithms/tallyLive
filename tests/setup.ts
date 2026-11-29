import "@testing-library/jest-dom";
import { vi } from "vitest";

process.env.DATABASE_URL ??= "postgresql://postgres:postgres@localhost:5432/pollpulse?schema=public";
process.env.REDIS_URL ??= "redis://127.0.0.1:6379";
process.env.AUTH_SECRET ??= "test-auth-secret-minimum-16-chars";
process.env.VOTER_COOKIE_SECRET ??= "test-voter-secret-16";
process.env.APP_URL ??= "http://localhost:3000";
process.env.REALTIME_DRIVER ??= "sse";
process.env.RATE_LIMIT_ENABLED ??= "true";

vi.mock("@/lib/auth", () => ({
  auth: vi.fn().mockResolvedValue(null),
}));
