import http from "k6/http";
import { check, sleep } from "k6";
import { Counter, Trend } from "k6/metrics";

/**
 * PollPulse k6 Load Test
 * Simulates 5,000 voters over 60s alongside 2,000 concurrent SSE watchers.
 *
 * Usage:
 *   BASE_URL=http://localhost:3000 POLL_ID=<pollId> OPTION_ID=<optionId> k6 run tests/load/pollpulse-k6.js
 */

const BASE_URL = __ENV.BASE_URL || "http://localhost:3000";
const POLL_ID = __ENV.POLL_ID || "demo-poll-id";
const OPTION_ID = __ENV.OPTION_ID || "demo-option-id";

const voteLatency = new Trend("vote_latency_ms");
const voteErrors = new Counter("vote_errors_total");

export const options = {
  scenarios: {
    voters: {
      executor: "ramping-arrival-rate",
      startRate: 20,
      timeUnit: "1s",
      preAllocatedVUs: 250,
      maxVUs: 1000,
      stages: [
        { duration: "15s", target: 85 },
        { duration: "30s", target: 110 },
        { duration: "15s", target: 50 },
      ],
      exec: "castVote",
    },
    sse_watchers: {
      executor: "constant-vus",
      vus: 2000,
      duration: "60s",
      exec: "watchResults",
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.02"],
    vote_latency_ms: ["p(95)<400"],
  },
};

export function castVote() {
  const payload = JSON.stringify({
    optionIds: [OPTION_ID],
  });

  const res = http.post(`${BASE_URL}/api/v1/polls/${POLL_ID}/vote`, payload, {
    headers: {
      "Content-Type": "application/json",
    },
    tags: { endpoint: "vote" },
  });

  voteLatency.add(res.timings.duration);

  const ok = check(res, {
    "vote status is 200, 201, or 409/429": (r) =>
      r.status === 200 || r.status === 201 || r.status === 409 || r.status === 429,
  });

  if (!ok) {
    voteErrors.add(1);
  }
}

export function watchResults() {
  const res = http.get(`${BASE_URL}/api/v1/polls/${POLL_ID}/stream`, {
    headers: {
      Accept: "text/event-stream",
    },
    timeout: "10s",
    tags: { endpoint: "sse" },
  });

  check(res, {
    "sse stream reachable": (r) => r.status === 200 || r.status === 204,
  });

  sleep(1);
}
