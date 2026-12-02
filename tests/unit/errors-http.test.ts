import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  AppError,
  conflict,
  forbidden,
  notFound,
  rateLimited,
  validation,
} from "@/lib/errors";
import { withHandler } from "@/lib/http";

describe("errors helpers", () => {
  it("constructs AppError instances with expected status and codes", () => {
    expect(notFound("Missing poll")).toMatchObject({
      status: 404,
      code: "POLL_NOT_FOUND",
      detail: "Missing poll",
    });
    expect(conflict("Duplicate vote")).toMatchObject({
      status: 409,
      code: "ALREADY_VOTED",
      detail: "Duplicate vote",
    });
    expect(forbidden("Not owner")).toMatchObject({
      status: 403,
      code: "FORBIDDEN",
      detail: "Not owner",
    });
    expect(rateLimited(30)).toMatchObject({
      status: 429,
      code: "RATE_LIMITED",
      retryAfterSeconds: 30,
    });
    expect(
      validation("Bad input", [{ path: "title", message: "Required", code: "too_small" }]),
    ).toMatchObject({
      status: 422,
      code: "VALIDATION_FAILED",
      fieldErrors: [{ path: "title", message: "Required", code: "too_small" }],
    });
  });
});

describe("withHandler", () => {
  it("returns standard { data, meta } envelope with X-Request-Id", async () => {
    const handler = withHandler(async () => ({
      data: { ok: true },
      meta: { cursor: "abc" },
      status: 201,
    }));

    const req = new NextRequest("http://localhost:3000/api/v1/test", {
      headers: { "x-request-id": "req-123" },
    });
    const res = await handler(req, { params: Promise.resolve({}) });

    expect(res.status).toBe(201);
    expect(res.headers.get("X-Request-Id")).toBe("req-123");
    const json = (await res.json()) as { data: { ok: boolean }; meta: { cursor: string } };
    expect(json).toEqual({ data: { ok: true }, meta: { cursor: "abc" } });
  });

  it("converts ZodError into RFC 9457 problem+json", async () => {
    const schema = z.object({ title: z.string().min(3) });
    const handler = withHandler(async () => {
      schema.parse({ title: "x" });
      return { data: null };
    });

    const req = new NextRequest("http://localhost:3000/api/v1/test");
    const res = await handler(req, { params: Promise.resolve({}) });

    expect(res.status).toBe(422);
    expect(res.headers.get("Content-Type")).toContain("application/problem+json");
    expect(res.headers.get("X-Request-Id")).toBeTruthy();

    const body = (await res.json()) as {
      status: number;
      code: string;
      errors: Array<{ path: string; message: string }>;
    };
    expect(body.status).toBe(422);
    expect(body.code).toBe("VALIDATION_FAILED");
    expect(body.errors[0]?.path).toBe("title");
  });

  it("catches AppError and sets Retry-After when rate limited", async () => {
    const handler = withHandler(async () => {
      throw rateLimited(45);
    });

    const req = new NextRequest("http://localhost:3000/api/v1/test");
    const res = await handler(req, { params: Promise.resolve({}) });

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("45");
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("RATE_LIMITED");
  });

import { logger } from "@/lib/logger";

  it("logs unknown errors and returns 500 problem+json", async () => {
    const errorSpy = vi.spyOn(logger, "error").mockImplementation((() => {}) as never);
    const handler = withHandler(async () => {
      throw new Error("boom");
    });

    const req = new NextRequest("http://localhost:3000/api/v1/test");
    const res = await handler(req, { params: Promise.resolve({}) });

    expect(res.status).toBe(500);
    expect(errorSpy).toHaveBeenCalledOnce();
    const body = (await res.json()) as { code: string; status: number };
    expect(body.code).toBe("INTERNAL");
    expect(body.status).toBe(500);

    errorSpy.mockRestore();
  });

  it("supports custom AppError subclassing", () => {
    const err = new AppError({
      code: "CUSTOM_ERR",
      status: 422,
      detail: "Unprocessable",
    });
    expect(err.code).toBe("CUSTOM_ERR");
    expect(err.status).toBe(422);
  });
});
