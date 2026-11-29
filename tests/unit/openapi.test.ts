import { describe, expect, it } from "vitest";
import { buildOpenApiDocument } from "@/lib/openapi";

describe("OpenAPI 3.1 document", () => {
  it("generates a valid OpenAPI 3.1.0 specification with registered schemas and paths", () => {
    const doc = buildOpenApiDocument();

    expect(doc.openapi).toBe("3.1.0");
    expect(doc.info.title).toBe("PollPulse API");
    expect(doc.paths?.["/api/v1/health"]).toBeDefined();

    const schemas = doc.components?.schemas ?? {};
    expect(schemas.CreatePollInput).toBeDefined();
    expect(schemas.UpdatePollInput).toBeDefined();
    expect(schemas.PollPublic).toBeDefined();
    expect(schemas.PollAdmin).toBeDefined();
    expect(schemas.ResultsSnapshot).toBeDefined();
    expect(schemas.CastVoteInput).toBeDefined();
    expect(schemas.CastVoteResult).toBeDefined();
    expect(schemas.ProblemDetails).toBeDefined();
    expect(schemas.SseEvent).toBeDefined();
  });
});
