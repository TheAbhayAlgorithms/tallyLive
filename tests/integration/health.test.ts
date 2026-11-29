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

import { GET as getHealth } from "@/app/api/v1/health/route";

describe("GET /api/v1/health", () => {
  it("returns 200 with db: true and redis: true when both are healthy", async () => {
    queryRawMock.mockResolvedValueOnce([{ "?column?": 1 }]);
    pingMock.mockResolvedValueOnce("PONG");

    const req = new NextRequest("http://localhost:3000/api/v1/health");
    const res = await getHealth(req, { params: Promise.resolve({}) });

    expect(res.status).toBe(200);
    expect(res.headers.get("X-Request-Id")).toBeTruthy();

    const json = (await res.json()) as {
      data: { status: string; db: boolean; redis: boolean; time: string };
    };
    expect(json.data.status).toBe("ok");
    expect(json.data.db).toBe(true);
    expect(json.data.redis).toBe(true);
    expect(typeof json.data.time).toBe("string");
  });

  it("returns 503 when redis is down", async () => {
    queryRawMock.mockResolvedValueOnce([{ "?column?": 1 }]);
    pingMock.mockRejectedValueOnce(new Error("Redis unavailable"));

    const req = new NextRequest("http://localhost:3000/api/v1/health");
    const res = await getHealth(req, { params: Promise.resolve({}) });

    expect(res.status).toBe(503);
    const json = (await res.json()) as {
      data: { status: string; db: boolean; redis: boolean };
    };
    expect(json.data.status).toBe("degraded");
    expect(json.data.db).toBe(true);
    expect(json.data.redis).toBe(false);
  });
});
