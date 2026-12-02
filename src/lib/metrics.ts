export interface MetricsSnapshot {
  votes_per_second: number;
  sse_connections: number;
  vote_latency_ms: {
    count: number;
    avg: number;
    p95: number;
    max: number;
  };
  rate_limited_total: number;
  realtime_publish_failures_total: number;
  sweeper_lag_seconds: number;
}

class MetricsRegistry {
  private voteTimestamps: number[] = [];
  private voteLatenciesMs: number[] = [];
  private sseConnections = 0;
  private rateLimitedTotal = 0;
  private realtimePublishFailuresTotal = 0;
  private sweeperLagSeconds = 0;

  private pruneOldVotes(now: number): void {
    const cutoff = now - 10_000;
    while (this.voteTimestamps.length > 0 && (this.voteTimestamps[0] ?? 0) < cutoff) {
      this.voteTimestamps.shift();
    }
  }

  recordVote(latencyMs: number, now = Date.now()): void {
    this.voteTimestamps.push(now);
    this.pruneOldVotes(now);

    if (Number.isFinite(latencyMs) && latencyMs >= 0) {
      this.voteLatenciesMs.push(latencyMs);
      if (this.voteLatenciesMs.length > 1000) {
        this.voteLatenciesMs.shift();
      }
    }
  }

  incrementSseConnections(): void {
    this.sseConnections += 1;
  }

  decrementSseConnections(): void {
    this.sseConnections = Math.max(0, this.sseConnections - 1);
  }

  setSseConnections(count: number): void {
    this.sseConnections = Math.max(0, Math.floor(count));
  }

  incrementRateLimited(): void {
    this.rateLimitedTotal += 1;
  }

  incrementRealtimePublishFailures(): void {
    this.realtimePublishFailuresTotal += 1;
  }

  setSweeperLagSeconds(seconds: number): void {
    this.sweeperLagSeconds = Math.max(0, seconds);
  }

  snapshot(now = Date.now()): MetricsSnapshot {
    this.pruneOldVotes(now);
    const votesPerSecond = Number((this.voteTimestamps.length / 10).toFixed(2));

    const sorted = [...this.voteLatenciesMs].sort((a, b) => a - b);
    const count = sorted.length;
    const sum = sorted.reduce((acc, v) => acc + v, 0);
    const avg = count > 0 ? Number((sum / count).toFixed(2)) : 0;
    const p95Index = count > 0 ? Math.min(count - 1, Math.floor(count * 0.95)) : 0;
    const p95 = count > 0 ? Number((sorted[p95Index] ?? 0).toFixed(2)) : 0;
    const max = count > 0 ? Number((sorted[count - 1] ?? 0).toFixed(2)) : 0;

    return {
      votes_per_second: votesPerSecond,
      sse_connections: this.sseConnections,
      vote_latency_ms: { count, avg, p95, max },
      rate_limited_total: this.rateLimitedTotal,
      realtime_publish_failures_total: this.realtimePublishFailuresTotal,
      sweeper_lag_seconds: this.sweeperLagSeconds,
    };
  }

  toPrometheusText(now = Date.now()): string {
    const snap = this.snapshot(now);
    return [
      "# HELP votes_per_second Rolling 10s rate of votes processed per second",
      "# TYPE votes_per_second gauge",
      `votes_per_second ${snap.votes_per_second}`,
      "# HELP sse_connections Active SSE watcher connections",
      "# TYPE sse_connections gauge",
      `sse_connections ${snap.sse_connections}`,
      "# HELP vote_latency_ms Vote processing latency in milliseconds",
      "# TYPE vote_latency_ms summary",
      `vote_latency_ms{quantile="0.95"} ${snap.vote_latency_ms.p95}`,
      `vote_latency_ms_avg ${snap.vote_latency_ms.avg}`,
      `vote_latency_ms_max ${snap.vote_latency_ms.max}`,
      `vote_latency_ms_count ${snap.vote_latency_ms.count}`,
      "# HELP rate_limited_total Total number of rate-limited requests",
      "# TYPE rate_limited_total counter",
      `rate_limited_total ${snap.rate_limited_total}`,
      "# HELP realtime_publish_failures_total Total realtime publish failures",
      "# TYPE realtime_publish_failures_total counter",
      `realtime_publish_failures_total ${snap.realtime_publish_failures_total}`,
      "# HELP sweeper_lag_seconds Seconds since last sweeper run or oldest due poll",
      "# TYPE sweeper_lag_seconds gauge",
      `sweeper_lag_seconds ${snap.sweeper_lag_seconds}`,
    ].join("\n");
  }

  reset(): void {
    this.voteTimestamps = [];
    this.voteLatenciesMs = [];
    this.sseConnections = 0;
    this.rateLimitedTotal = 0;
    this.realtimePublishFailuresTotal = 0;
    this.sweeperLagSeconds = 0;
  }
}

export const metrics = new MetricsRegistry();
