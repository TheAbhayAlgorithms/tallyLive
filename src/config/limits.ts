export interface RateLimitPolicy {
  readonly limit: number;
  readonly windowSec: number;
}

/**
 * Centralized sliding-window rate limit policies.
 * Keys combine identity layers (voterId, userId, and proxy-safe hashed IP).
 */
export const RATE_LIMIT_POLICIES = {
  createPollAnonymous: { limit: 5, windowSec: 3600 },
  createPollAuthenticated: { limit: 30, windowSec: 3600 },
  votePerVoter: { limit: 30, windowSec: 60 },
  votePerIp: { limit: 300, windowSec: 60 },
  sseConnectPerIp: { limit: 20, windowSec: 60 },
  reportPerVoter: { limit: 5, windowSec: 3600 },
  exportPerOwner: { limit: 10, windowSec: 3600 },
  authPerIp: { limit: 10, windowSec: 60 },
  embedTokenPerIp: { limit: 30, windowSec: 60 },
} as const satisfies Record<string, RateLimitPolicy>;

export type RateLimitPolicyName = keyof typeof RATE_LIMIT_POLICIES;

export const BURST_DETECTION_POLICY = {
  windowSec: 1,
  voteBurstThreshold: 50,
  minDistinctIpHashes: 5,
} as const;
