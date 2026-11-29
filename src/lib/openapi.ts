import {
  OpenAPIRegistry,
  OpenApiGeneratorV31,
  type RouteConfig,
  extendZodWithOpenApi,
} from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import {
  CastVoteInputSchema,
  CastVoteResultSchema,
  CreatePollInputSchema,
  CursorSchema,
  IsoDateSchema,
  LimitSchema,
  PollAdminSchema,
  PollCodeSchema,
  PollIdSchema,
  PollPublicSchema,
  PresenceEventSchema,
  ProblemDetailsSchema,
  ResultsEventSchema,
  ResultsSnapshotSchema,
  RoundEventSchema,
  SseEventSchema,
  StatusEventSchema,
  UpdatePollInputSchema,
} from "@/contracts";

extendZodWithOpenApi(z);

export const openApiRegistry = new OpenAPIRegistry();

openApiRegistry.register("PollId", PollIdSchema);
openApiRegistry.register("PollCode", PollCodeSchema);
openApiRegistry.register("IsoDate", IsoDateSchema);
openApiRegistry.register("Cursor", CursorSchema);
openApiRegistry.register("Limit", LimitSchema);
openApiRegistry.register("ProblemDetails", ProblemDetailsSchema);
openApiRegistry.register("CreatePollInput", CreatePollInputSchema);
openApiRegistry.register("UpdatePollInput", UpdatePollInputSchema);
openApiRegistry.register("PollPublic", PollPublicSchema);
openApiRegistry.register("PollAdmin", PollAdminSchema);
openApiRegistry.register("ResultsSnapshot", ResultsSnapshotSchema);
openApiRegistry.register("CastVoteInput", CastVoteInputSchema);
openApiRegistry.register("CastVoteResult", CastVoteResultSchema);
openApiRegistry.register("ResultsEvent", ResultsEventSchema);
openApiRegistry.register("StatusEvent", StatusEventSchema);
openApiRegistry.register("PresenceEvent", PresenceEventSchema);
openApiRegistry.register("RoundEvent", RoundEventSchema);
openApiRegistry.register("SseEvent", SseEventSchema);

export function registerRoute(config: RouteConfig): void {
  openApiRegistry.registerPath(config);
}

registerRoute({
  method: "get",
  path: "/api/v1/health",
  summary: "Service health check",
  tags: ["System"],
  responses: {
    200: {
      description: "Database and Redis are healthy",
      content: {
        "application/json": {
          schema: z.object({
            data: z.object({
              status: z.enum(["ok", "degraded"]),
              db: z.boolean(),
              redis: z.boolean(),
              time: z.string(),
            }),
          }),
        },
      },
    },
    503: {
      description: "One or more dependencies are degraded",
      content: {
        "application/problem+json": {
          schema: ProblemDetailsSchema,
        },
      },
    },
  },
});

export function buildOpenApiDocument() {
  const generator = new OpenApiGeneratorV31(openApiRegistry.definitions);
  return generator.generateDocument({
    openapi: "3.1.0",
    info: {
      title: "PollPulse API",
      version: "1.0.0",
      description: "Real-time polling platform REST and SSE API.",
    },
    servers: [{ url: "/" }],
  });
}
