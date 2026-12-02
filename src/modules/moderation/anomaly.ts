import { db } from "@/lib/db";
import { redis } from "@/lib/redis";

export interface AnomalySignals {
  votesInLast10s: number;
  sameIpUaCount: number;
  uniqueIpHashesInWindow: number;
}

/**
 * Pure ballot-stuffing suspicion score (0..100) from streaming vote signals:
 * - High volume sharing a single (ipHash, userAgentHash)
 * - Burst spike (> 20 votes/10s from few distinct IP hashes)
 */
export function computeSuspicionScore(signals: AnomalySignals): number {
  let score = 0;

  // Concentrated votes from identical IP + User-Agent fingerprint
  if (signals.sameIpUaCount >= 20) {
    score += 55;
  } else if (signals.sameIpUaCount >= 10) {
    score += 35;
  } else if (signals.sameIpUaCount >= 5) {
    score += 15;
  }

  // Burst rate with low IP diversity (botnet signature)
  if (signals.votesInLast10s >= 30 && signals.uniqueIpHashesInWindow <= 5) {
    score += 45;
  } else if (signals.votesInLast10s >= 15 && signals.uniqueIpHashesInWindow <= 3) {
    score += 30;
  } else if (signals.votesInLast10s >= 40) {
    score += 20;
  }

  return Math.min(100, Math.max(0, score));
}

/**
 * Records streaming vote heuristics in Redis (with 60s window) and persists
 * elevated suspicionScore on Poll + writes an AuditLog flag when score >= 50.
 * Fail-open if Redis is unavailable.
 */
export async function recordVoteAnomalySignal(params: {
  pollId: string;
  ipHash: string;
  userAgentHash: string;
}): Promise<number> {
  try {
    const bucket = Math.floor(Date.now() / 10_000);
    const burstKey = `anom:burst:${params.pollId}:${bucket}`;
    const ipSetKey = `anom:ips:${params.pollId}:${bucket}`;
    const fpKey = `anom:fp:${params.pollId}:${params.ipHash}:${params.userAgentHash}`;

    const pipe = redis.pipeline();
    pipe.incr(burstKey);
    pipe.expire(burstKey, 60);
    pipe.sadd(ipSetKey, params.ipHash);
    pipe.expire(ipSetKey, 60);
    pipe.incr(fpKey);
    pipe.expire(fpKey, 300);
    pipe.scard(ipSetKey);

    const results = await pipe.exec();
    const votesInLast10s = Number(results?.[0]?.[1] ?? 1);
    const sameIpUaCount = Number(results?.[4]?.[1] ?? 1);
    const uniqueIpHashesInWindow = Number(results?.[6]?.[1] ?? 1);

    const score = computeSuspicionScore({
      votesInLast10s,
      sameIpUaCount,
      uniqueIpHashesInWindow,
    });

    if (score >= 40) {
      await db.poll.updateMany({
        where: { id: params.pollId, suspicionScore: { lt: score } },
        data: { suspicionScore: score },
      });

      if (score >= 60) {
        await db.auditLog.create({
          data: {
            pollId: params.pollId,
            action: "ANOMALY_DETECTED",
            meta: {
              suspicionScore: score,
              votesInLast10s,
              sameIpUaCount,
              uniqueIpHashesInWindow,
            } as object,
          },
        });
      }
    }

    return score;
  } catch {
    return 0;
  }
}
