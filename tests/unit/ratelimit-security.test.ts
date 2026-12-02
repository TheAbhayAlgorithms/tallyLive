import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { checkBotUserAgentHeuristics, checkHoneypotAndSubmitTiming } from "@/lib/abuse";
import { getClientIp, hashIpAddress } from "@/lib/http";
import { checkInMemorySlidingWindow, createRateLimiter } from "@/lib/ratelimit";
import { buildSecurityHeaders } from "@/lib/security-headers";

describe("Feature 10 — Rate limiter & security helpers", () => {
  it("enforces sliding-window boundaries and expires old timestamps accurately", () => {
    const store = new Map<string, { timestamps: number[] }>();
    const opts = { limit: 3, windowSec: 10 };

    // t = 1000..1002 -> 3 allowed
    expect(checkInMemorySlidingWindow(store, "k", { ...opts, nowMs: 1_000 })).toMatchObject({
      allowed: true,
      remaining: 2,
    });
    expect(checkInMemorySlidingWindow(store, "k", { ...opts, nowMs: 2_000 })).toMatchObject({
      allowed: true,
      remaining: 1,
    });
    expect(checkInMemorySlidingWindow(store, "k", { ...opts, nowMs: 3_000 })).toMatchObject({
      allowed: true,
      remaining: 0,
    });

    // t = 9000 -> still inside [1000..11000), blocked
    const blocked = checkInMemorySlidingWindow(store, "k", { ...opts, nowMs: 9_000 });
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(2);

    // t = 11001 -> t=1000 expired cleanly, allowed again!
    expect(checkInMemorySlidingWindow(store, "k", { ...opts, nowMs: 11_001 })).toMatchObject({
      allowed: true,
      remaining: 0,
    });
  });

  it("handles concurrent calls cleanly and applies fail-open vs fail-closed when Redis errors", async () => {
    const failingOpenLimiter = createRateLimiter({
      evalLua: async () => {
        throw new Error("Redis connection refused");
      },
    });

    const openResult = await failingOpenLimiter("votes:1", {
      limit: 30,
      windowSec: 60,
      failMode: "open",
    });
    expect(openResult.allowed).toBe(true);

    const closedResult = await failingOpenLimiter("create:1", {
      limit: 5,
      windowSec: 3600,
      failMode: "closed",
    });
    expect(closedResult.allowed).toBe(false);
    expect(closedResult.retryAfterSeconds).toBe(30);

    // In-memory concurrent burst test: 10 parallel requests with limit 4 -> 4 allowed, 6 blocked
    const memFailLimiter = createRateLimiter({
      evalLua: async () => {
        throw new Error("Redis down");
      },
    });
    const concurrentResults = await Promise.all(
      Array.from({ length: 10 }, () =>
        memFailLimiter("burst:k", { limit: 4, windowSec: 60, failMode: "memory" }),
      ),
    );
    expect(concurrentResults.filter((r) => r.allowed)).toHaveLength(4);
    expect(concurrentResults.filter((r) => !r.allowed)).toHaveLength(6);
  });

  it("builds strict CSP headers with nonce and restricts frame-ancestors outside /embed", () => {
    const appHeaders = buildSecurityHeaders({ nonce: "abc123==", pathname: "/p/7Kp9mQx" });
    const csp = appHeaders["Content-Security-Policy"] ?? "";
    expect(csp).toContain("script-src 'self' 'nonce-abc123=='");
    expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(appHeaders["X-Content-Type-Options"]).toBe("nosniff");
    expect(appHeaders["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(appHeaders["Permissions-Policy"]).toContain("camera=()");
    expect(appHeaders["Strict-Transport-Security"]).toContain("max-age=31536000");

    const embedHeaders = buildSecurityHeaders({ nonce: "abc123==", pathname: "/embed/7Kp9mQx" });
    expect(embedHeaders["Content-Security-Policy"]).toContain("frame-ancestors *");
  });

  it("extracts rightmost trusted proxy IP, hashes daily, and enforces honeypot/timing + bot heuristics", () => {
    const req = new NextRequest("http://localhost:3000/api/v1/polls", {
      headers: {
        "x-forwarded-for": "1.2.3.4, 203.0.113.55",
        "user-agent": "curl/8.4.0",
      },
    });
    // TRUSTED_PROXY_COUNT defaults to 1 -> picks rightmost proxy-appended IP, ignoring spoofed leftmost 1.2.3.4
    expect(getClientIp(req)).toBe("203.0.113.55");
    const h1 = hashIpAddress("203.0.113.55", new Date("2026-12-02T10:00:00Z"));
    const h2 = hashIpAddress("203.0.113.55", new Date("2026-12-03T10:00:00Z"));
    expect(h1).not.toBe("203.0.113.55");
    expect(h1).not.toBe(h2);

    expect(checkBotUserAgentHeuristics(req, "req-1")).toBe(true);

    expect(() =>
      checkHoneypotAndSubmitTiming({ _hp: "http://spam.example", _startedAt: 1000 }, "req-1", 5000),
    ).toThrowError(/Form validation failed/);

    expect(() =>
      checkHoneypotAndSubmitTiming({ _hp: "", _startedAt: 4999 }, "req-1", 5000),
    ).toThrowError(/submitted too quickly/);

    expect(() =>
      checkHoneypotAndSubmitTiming({ _hp: "", _startedAt: 1000 }, "req-1", 5000),
    ).not.toThrow();
  });
});
