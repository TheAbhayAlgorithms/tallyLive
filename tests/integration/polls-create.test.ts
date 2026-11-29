import { NextRequest } from "next/server";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { POST as createPoll } from "@/app/api/v1/polls/route";
import { GET as getTemplates } from "@/app/api/v1/templates/route";

describe("Feature 1 API integration (POST /polls & GET /templates)", () => {
  const createdIds: string[] = [];

  afterAll(async () => {
    if (createdIds.length > 0) {
      await db.poll.deleteMany({ where: { id: { in: createdIds } } });
    }
  });

  it("creates a poll with 201, Location header, adminKey, and supports idempotent replay", async () => {
    const idemKey = `feature1-idem-${Date.now()}-abcdef`;
    const body = JSON.stringify({
      question: "Which database for analytics?",
      type: "SINGLE",
      options: [{ label: "Postgres" }, { label: "ClickHouse" }],
    });

    const req1 = new NextRequest("http://localhost:3000/api/v1/polls", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": String(Buffer.byteLength(body)),
        "Idempotency-Key": idemKey,
        "x-forwarded-for": `10.0.0.${Math.floor(Math.random() * 200) + 1}`,
      },
      body,
    });

    const res1 = await createPoll(req1, { params: Promise.resolve({}) });
    expect(res1.status).toBe(201);
    const json1 = (await res1.json()) as {
      data: { id: string; code: string; adminKey?: string; adminUrl: string };
    };
    createdIds.push(json1.data.id);

    expect(res1.headers.get("Location")).toBe(`/api/v1/polls/${json1.data.id}`);
    expect(json1.data.code).toMatch(/^[1-9A-HJ-NP-Za-km-z]{7}$/);
    expect(json1.data.adminKey).toBeTruthy();

    // Replay with same key and body
    const req2 = new NextRequest("http://localhost:3000/api/v1/polls", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": String(Buffer.byteLength(body)),
        "Idempotency-Key": idemKey,
        cookie: res1.headers.get("set-cookie")?.split(";")[0] ?? "",
      },
      body,
    });

    const res2 = await createPoll(req2, { params: Promise.resolve({}) });
    expect(res2.status).toBe(201);
    expect(res2.headers.get("Idempotent-Replay")).toBe("true");
    const json2 = (await res2.json()) as { data: { id: string } };
    expect(json2.data.id).toBe(json1.data.id);
  });

  it("returns 422 with field paths on invalid payload", async () => {
    const body = JSON.stringify({
      question: "Yes or no?",
      type: "SINGLE",
      options: [{ label: "Yes" }, { label: "yes" }],
    });
    const req = new NextRequest("http://localhost:3000/api/v1/polls", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": String(Buffer.byteLength(body)),
      },
      body,
    });

    const res = await createPoll(req, { params: Promise.resolve({}) });
    expect(res.status).toBe(422);
    const problem = (await res.json()) as {
      code: string;
      errors: Array<{ path: string; message: string }>;
    };
    expect(problem.code).toBe("VALIDATION_FAILED");
    expect(problem.errors[0]?.path).toBe("options.1.label");
  });

  it("returns seeded public templates from GET /api/v1/templates", async () => {
    const req = new NextRequest("http://localhost:3000/api/v1/templates");
    const res = await getTemplates(req, { params: Promise.resolve({}) });
    expect(res.status).toBe(200);
    const json = (await res.json()) as { data: Array<{ slug: string }> };
    expect(json.data.length).toBeGreaterThanOrEqual(8);
  });
});
