import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

const queryRawMock = vi.fn();
const pingMock = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    $queryRaw: (...args: unknown[]) => queryRawMock(...args),
  },
}));

vi.mock("@/lib/redis", () => ({
  redisStore: {
    ping: () => pingMock(),
  },
}));

import { GET as getMetrics } from "@/app/api/v1/metrics/route";
import { GET as getReady } from "@/app/api/v1/ready/route";

describe("GET /api/v1/ready & /api/v1/metrics", () => {
  it("returns 200 with migrationsApplied: true when DB, migrations, and Redis are ready", async () => {
    queryRawMock
      .mockResolvedValueOnce([{ "?column?": 1 }])
      .mockResolvedValueOnce([{ count: 5 }]);
    pingMock.mockResolvedValueOnce("PONG");

    const req = new NextRequest("http://localhost:3000/api/v1/ready");
    const res = await getReady(req, { params: Promise.resolve({}) });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: {
        status: string;
        db: boolean;
        redis: boolean;
        migrationsApplied: boolean;
        appliedMigrationsCount: number;
      };
    };
    expect(body.data.status).toBe("ready");
    expect(body.data.db).toBe(true);
    expect(body.data.redis).toBe(true);
    expect(body.data.migrationsApplied).toBe(true);
    expect(body.data.appliedMigrationsCount).toBe(5);
  });

  it("returns 503 when migrations have not been applied", async () => {
    queryRawMock
      .mockResolvedValueOnce([{ "?column?": 1 }])
      .mockResolvedValueOnce([{ count: 0 }]);
    pingMock.mockResolvedValueOnce("PONG");

    const req = new NextRequest("http://localhost:3000/api/v1/ready");
    const res = await getReady(req, { params: Promise.resolve({}) });

    expect(res.status).toBe(503);
    const body = (await res.json()) as {
      data: { status: string; migrationsApplied: boolean };
    };
    expect(body.data.status).toBe("not_ready");
    expect(body.data.migrationsApplied).toBe(false);
  });

  it("returns Prometheus text and JSON from /api/v1/metrics", async () => {
    const promReq = new NextRequest("http://localhost:3000/api/v1/metrics");
    const promRes = await getMetrics(promReq);
    expect(promRes.status).toBe(200);
    expect(promRes.headers.get("Content-Type")).toContain("text/plain");
    const promText = await promRes.text();
    expect(promText).toContain("votes_per_second");

    const jsonReq = new NextRequest("http://localhost:3000/api/v1/metrics", {
      headers: { Accept: "application/json" },
    });
    const jsonRes = await getMetrics(jsonReq);
    expect(jsonRes.status).toBe(200);
    const jsonBody = (await jsonRes.json()) as { votes_per_second: number };
    expect(typeof jsonBody.votes_per_second).toBe("number");
  });
});
