# PollPulse Observability & Operations Guide

## Health & Readiness Endpoints

- `GET /api/v1/health`: Lightweight liveness/dependency probe verifying Postgres (`SELECT 1`) and Redis (`PING`).
- `GET /api/v1/ready`: Full readiness probe verifying Postgres, Redis, and that Prisma migrations in `_prisma_migrations` have been applied (`finished_at IS NOT NULL`). Returns `200` when ready, `503` otherwise.
- `GET /api/v1/metrics`: Exports runtime metrics in Prometheus text format (`text/plain; version=0.0.4`) or JSON (`Accept: application/json`).

## Core Metrics

| Metric                            | Type    | Description                                            |
| --------------------------------- | ------- | ------------------------------------------------------ |
| `votes_per_second`                | Gauge   | Rolling 10-second vote throughput                      |
| `sse_connections`                 | Gauge   | Active Server-Sent Events watcher connections          |
| `vote_latency_ms`                 | Summary | Vote processing latency (`p95`, `avg`, `max`, `count`) |
| `rate_limited_total`              | Counter | Total requests rejected by Redis rate limiting (`429`) |
| `realtime_publish_failures_total` | Counter | Failed realtime fan-out publishes                      |
| `sweeper_lag_seconds`             | Gauge   | Seconds since last scheduled poll sweeper execution    |

## Dashboards

Recommended Grafana / Datadog panels:

1. **Traffic & Throughput**: `votes_per_second` and `sse_connections` over time.
2. **Latency SLOs**: `vote_latency_ms{quantile="0.95"}` against the 250ms target threshold.
3. **Abuse & Reliability**: `rate(rate_limited_total[5m])` and `rate(realtime_publish_failures_total[5m])`.
4. **Background Jobs**: `sweeper_lag_seconds` (cron `/api/internal/sweep` runs daily at `0 0 * * *` UTC per `vercel.json`).

## Alert Rules

| Alert                   | Condition                                            | Severity | Action                                                          |
| ----------------------- | ---------------------------------------------------- | -------- | --------------------------------------------------------------- |
| Readiness Probe Failing | `/api/v1/ready` returns `503` for > 2m               | Critical | Check Postgres/Redis connectivity and pending Prisma migrations |
| High Vote P95 Latency   | `vote_latency_ms{quantile="0.95"} > 500` for 5m      | Warning  | Inspect DB connection pool saturation and Redis latency         |
| Realtime Fan-out Errors | `increase(realtime_publish_failures_total[5m]) > 10` | Warning  | Verify Redis pub/sub or configured `REALTIME_DRIVER`            |
| Sweeper Lag             | `sweeper_lag_seconds > 600`                          | Warning  | Verify Vercel Cron / scheduler calls to `/api/internal/sweep`   |
| Rate Limit Spike        | `rate(rate_limited_total[1m]) > 100`                 | Info     | Inspect `AnomalyLog` and poll moderation queue for bot activity |

## Structured Logging

PollPulse uses `pino` structured JSON logs (`src/lib/logger.ts`) with `requestId` correlation on API routes. Ship stdout JSON logs to your log aggregator (Datadog, Loki, Axiom, or Vercel Logs).
