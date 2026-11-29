import { describe, expect, it } from "vitest";
import { buildOpenApiDocument } from "@/lib/openapi";

describe("OpenAPI 3.1 document", () => {
  it("generates a valid OpenAPI 3.1.0 specification with registered schemas and paths", () => {
    const doc = buildOpenApiDocument();

    expect(doc.openapi).toBe("3.1.0");
    expect(doc.info.title).toBe("PollPulse API");
    expect(doc.paths?.["/api/v1/health"]).toBeDefined();
    expect(doc.paths?.["/api/v1/polls"]).toBeDefined();
    expect(doc.paths?.["/api/v1/polls/{id}"]).toBeDefined();
    expect(doc.paths?.["/api/v1/polls/{id}/votes"]).toBeDefined();
    expect(doc.paths?.["/api/v1/polls/{id}/results"]).toBeDefined();
    expect(doc.paths?.["/api/v1/polls/{id}/stream"]).toBeDefined();
    expect(doc.paths?.["/api/v1/polls/{id}/close"]).toBeDefined();
    expect(doc.paths?.["/api/v1/polls/{id}/reopen"]).toBeDefined();
    expect(doc.paths?.["/api/v1/polls/{id}/export"]).toBeDefined();
    expect(doc.paths?.["/api/v1/polls/{id}/insights"]).toBeDefined();
    expect(doc.paths?.["/api/v1/polls/{id}/reports"]).toBeDefined();
    expect(doc.paths?.["/api/v1/polls/{id}/rounds"]).toBeDefined();
    expect(doc.paths?.["/api/v1/templates"]).toBeDefined();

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
