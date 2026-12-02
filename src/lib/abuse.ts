import type { NextRequest } from "next/server";
import { env } from "@/config/env";
import { features } from "@/config/features";
import { BURST_DETECTION_POLICY } from "@/config/limits";
import { forbidden, validation } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { redis } from "@/lib/redis";

const BOT_UA_PATTERN =
  /(curl\/|wget\/|python-requests|go-http-client|scrapy|httpclient|headlesschrome|phantomjs|bot\b|spider\b)/i;

/**
 * Heuristically inspects User-Agent for automation signatures.
 * Log-only by default (does not block legitimate CLI/tooling integrations).
 */
export function checkBotUserAgentHeuristics(req: NextRequest, requestId: string): boolean {
  const ua = req.headers.get("user-agent")?.trim() ?? "";
  const suspicious = ua.length === 0 || BOT_UA_PATTERN.test(ua);
  if (suspicious) {
    logger.info(
      {
        requestId,
        event: "bot_ua_heuristic",
        path: req.nextUrl?.pathname ?? "",
        emptyUa: ua.length === 0,
      },
      "Automated User-Agent heuristic matched (log-only)",
    );
  }
  return suspicious;
}

/**
 * Enforces optional honeypot (`_hp`) and minimum-time-to-submit (`_startedAt`)
 * checks sent by the browser create-poll form.
 */
export function checkHoneypotAndSubmitTiming(
  parsedJson: unknown,
  requestId: string,
  nowMs: number = Date.now(),
): void {
  if (!parsedJson || typeof parsedJson !== "object" || Array.isArray(parsedJson)) {
    return;
  }

  const record = parsedJson as Record<string, unknown>;
  if (typeof record._hp === "string" && record._hp.trim().length > 0) {
    logger.warn({ requestId, event: "honeypot_triggered" }, "Honeypot field was filled");
    throw validation("Form validation failed", [
      { path: "question", message: "Automated submission detected", code: "custom" },
    ]);
  }

  if (typeof record._startedAt === "number" && Number.isFinite(record._startedAt)) {
    const elapsedMs = nowMs - record._startedAt;
    if (elapsedMs < env.MIN_FORM_SUBMIT_MS) {
      logger.warn(
        { requestId, event: "min_submit_time_failed", elapsedMs },
        "Form submitted faster than minimum human threshold",
      );
      throw validation("Form submitted too quickly; please review and retry", [
        { path: "question", message: "Please wait a moment before submitting", code: "custom" },
      ]);
    }
  }
}

/**
 * Tracks 1-second vote velocity & distinct IP hash count per poll in Redis.
 * Flags suspicious bursts (>50 votes/sec from <5 distinct IP hashes).
 */
export async function recordVoteBurstTelemetry(
  pollId: string,
  ipHash: string,
  requestId: string,
  nowSec: number = Math.floor(Date.now() / 1000),
): Promise<{ burstChallengeRecommended: boolean; votesInSecond: number; distinctIps: number }> {
  const countKey = `burst:count:${pollId}:${nowSec}`;
  const ipsKey = `burst:ips:${pollId}:${nowSec}`;
  try {
    if (redis.status === "wait") {
      await redis.connect();
    }
    const pipeline = redis.pipeline();
    pipeline.incr(countKey);
    pipeline.expire(countKey, 5);
    pipeline.sadd(ipsKey, ipHash);
    pipeline.expire(ipsKey, 5);
    pipeline.scard(ipsKey);
    const results = await pipeline.exec();
    const votesInSecond = Number(results?.[0]?.[1] ?? 0);
    const distinctIps = Number(results?.[4]?.[1] ?? 0);

    const suspicious =
      votesInSecond > BURST_DETECTION_POLICY.voteBurstThreshold &&
      distinctIps < BURST_DETECTION_POLICY.minDistinctIpHashes;

    if (suspicious) {
      logger.warn(
        {
          requestId,
          pollId,
          votesInSecond,
          distinctIps,
          event: "suspicious_vote_burst",
        },
        "High vote velocity from few distinct IP hashes detected",
      );
    }

    return { burstChallengeRecommended: suspicious, votesInSecond, distinctIps };
  } catch {
    return { burstChallengeRecommended: false, votesInSecond: 0, distinctIps: 0 };
  }
}

/**
 * Verifies Cloudflare Turnstile token when Turnstile feature flag is enabled.
 */
export async function verifyTurnstileIfEnabled(params: {
  token?: unknown;
  ip?: string;
  requestId: string;
}): Promise<void> {
  if (!features.turnstile) return;

  const token = typeof params.token === "string" ? params.token.trim() : "";
  if (!token) {
    throw forbidden("Verification challenge required");
  }

  const form = new URLSearchParams();
  form.set("secret", env.TURNSTILE_SECRET_KEY);
  form.set("response", token);
  if (params.ip) {
    form.set("remoteip", params.ip);
  }

  const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: form,
  });

  if (!res.ok) {
    logger.warn(
      { requestId: params.requestId, status: res.status, event: "turnstile_verify_http_error" },
      "Turnstile verification HTTP failure",
    );
    throw forbidden("Challenge verification failed");
  }

  const data = (await res.json()) as { success?: boolean };
  if (!data.success) {
    throw forbidden("Challenge verification failed");
  }
}
