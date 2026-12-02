import { beforeEach, describe, expect, it } from "vitest";

import { parseEnv } from "@/config/env";
import { features } from "@/config/features";
import { metrics } from "@/lib/metrics";

describe("Module 5: metrics and Vercel env config", () => {
  beforeEach(() => {
    metrics.reset();
  });

  it("derives APP_URL from VERCEL_URL when APP_URL is omitted", () => {
    const parsed = parseEnv({
      DATABASE_URL: "postgresql://user:pass@localhost:5432/pollpulse",
      REDIS_URL: "redis://localhost:6379",
      AUTH_SECRET: "super-secret-auth-key-1234",
      VOTER_COOKIE_SECRET: "super-secret-cookie-key-1234",
      VERCEL_URL: "pollpulse-preview.vercel.app",
    });

    expect(parsed.APP_URL).toBe("https://pollpulse-preview.vercel.app");
    expect(parsed.FEATURE_ROUNDS).toBe(true);
    expect(parsed.FEATURE_EMBEDS).toBe(true);
    expect(parsed.FEATURE_STRICT_VOTING).toBe(true);
  });

  it("exposes feature flags including rounds, embeds, and strictVoting", () => {
    expect(typeof features.rounds).toBe("boolean");
    expect(typeof features.embeds).toBe("boolean");
    expect(typeof features.strictVoting).toBe("boolean");
  });

  it("tracks votes_per_second, sse_connections, vote_latency_ms, rate_limited_total, realtime_publish_failures_total, and sweeper_lag_seconds", () => {
    const now = 1_700_000_000_000;
    metrics.recordVote(12, now);
    metrics.recordVote(48, now + 100);
    metrics.incrementSseConnections();
    metrics.incrementSseConnections();
    metrics.decrementSseConnections();
    metrics.incrementRateLimited();
    metrics.incrementRealtimePublishFailures();
    metrics.setSweeperLagSeconds(15);

    const snap = metrics.snapshot(now + 200);
    expect(snap.votes_per_second).toBe(0.2);
    expect(snap.sse_connections).toBe(1);
    expect(snap.vote_latency_ms.count).toBe(2);
    expect(snap.vote_latency_ms.avg).toBe(30);
    expect(snap.vote_latency_ms.p95).toBe(48);
    expect(snap.vote_latency_ms.max).toBe(48);
    expect(snap.rate_limited_total).toBe(1);
    expect(snap.realtime_publish_failures_total).toBe(1);
    expect(snap.sweeper_lag_seconds).toBe(15);

    const prom = metrics.toPrometheusText(now + 200);
    expect(prom).toContain("votes_per_second 0.2");
    expect(prom).toContain("sse_connections 1");
    expect(prom).toContain('vote_latency_ms{quantile="0.95"} 48');
    expect(prom).toContain("rate_limited_total 1");
    expect(prom).toContain("realtime_publish_failures_total 1");
    expect(prom).toContain("sweeper_lag_seconds 15");
  });
});
