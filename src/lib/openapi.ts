import {
  OpenAPIRegistry,
  OpenApiGeneratorV31,
  type RouteConfig,
  extendZodWithOpenApi,
} from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import {
  AuditLogEntrySchema,
  CastVoteInputSchema,
  CastVoteResultSchema,
  CreatePollInputSchema,
  CursorSchema,
  DashboardSortSchema,
  DashboardStatusFilterSchema,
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

const ProblemResponse = {
  description: "RFC 9457 Problem Details",
  content: {
    "application/problem+json": {
      schema: ProblemDetailsSchema,
    },
  },
};

const IdOrCodeParamSchema = z.object({
  id: z.string().min(1).openapi({ description: "Poll ID or 7-character short code" }),
});

const AdminKeyHeaderSchema = z.object({
  "X-Admin-Key": z.string().optional(),
});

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
    503: ProblemResponse,
  },
});

registerRoute({
  method: "get",
  path: "/api/v1/ready",
  summary: "Readiness probe (DB, Redis, migrations)",
  tags: ["System"],
  responses: {
    200: {
      description: "Service is ready to accept traffic",
      content: {
        "application/json": {
          schema: z.object({
            data: z.object({
              status: z.enum(["ready", "not_ready"]),
              db: z.boolean(),
              redis: z.boolean(),
              migrationsApplied: z.boolean(),
              appliedMigrationsCount: z.number(),
              time: z.string(),
            }),
          }),
        },
      },
    },
    503: ProblemResponse,
  },
});

registerRoute({
  method: "get",
  path: "/api/v1/metrics",
  summary: "Prometheus / JSON observability metrics",
  tags: ["System"],
  responses: {
    200: {
      description: "Current metrics snapshot",
    },
  },
});

registerRoute({
  method: "get",
  path: "/api/v1/openapi.json",
  summary: "OpenAPI 3.1 specification",
  tags: ["System"],
  responses: {
    200: {
      description: "OpenAPI 3.1 JSON document",
    },
  },
});

registerRoute({
  method: "post",
  path: "/api/v1/polls",
  summary: "Create a poll",
  tags: ["Polls"],
  request: {
    headers: z.object({ "Idempotency-Key": z.string().min(16).max(64).optional() }),
    body: { required: true, content: { "application/json": { schema: CreatePollInputSchema } } },
  },
  responses: {
    201: {
      description: "Poll created",
      content: { "application/json": { schema: z.object({ data: PollAdminSchema }) } },
    },
    400: ProblemResponse,
    409: ProblemResponse,
    422: ProblemResponse,
    429: ProblemResponse,
  },
});

registerRoute({
  method: "get",
  path: "/api/v1/polls",
  summary: "List my polls",
  tags: ["Polls"],
  request: {
    query: z.object({
      cursor: CursorSchema.optional(),
      limit: LimitSchema.optional(),
      status: DashboardStatusFilterSchema.optional(),
      sort: DashboardSortSchema.optional(),
      q: z.string().max(200).optional(),
    }),
  },
  responses: {
    200: {
      description: "Paginated polls list",
      content: {
        "application/json": {
          schema: z.object({
            data: z.array(PollAdminSchema),
            meta: z.object({ nextCursor: z.string().nullable(), limit: z.number().int() }),
          }),
        },
      },
    },
    400: ProblemResponse,
    401: ProblemResponse,
  },
});

registerRoute({
  method: "get",
  path: "/api/v1/polls/{id}",
  summary: "Get poll for voting",
  tags: ["Polls"],
  request: { params: IdOrCodeParamSchema },
  responses: {
    200: {
      description: "Poll public payload with viewer state",
      content: { "application/json": { schema: z.object({ data: PollPublicSchema }) } },
    },
    304: { description: "Not Modified" },
    404: ProblemResponse,
    410: ProblemResponse,
  },
});

registerRoute({
  method: "patch",
  path: "/api/v1/polls/{id}",
  summary: "Edit poll",
  tags: ["Polls"],
  request: {
    params: IdOrCodeParamSchema,
    headers: AdminKeyHeaderSchema,
    body: { required: true, content: { "application/json": { schema: UpdatePollInputSchema } } },
  },
  responses: {
    200: {
      description: "Poll updated",
      content: { "application/json": { schema: z.object({ data: PollAdminSchema }) } },
    },
    401: ProblemResponse,
    403: ProblemResponse,
    404: ProblemResponse,
    422: ProblemResponse,
  },
});

registerRoute({
  method: "delete",
  path: "/api/v1/polls/{id}",
  summary: "Soft delete poll",
  tags: ["Polls"],
  request: { params: IdOrCodeParamSchema, headers: AdminKeyHeaderSchema },
  responses: {
    204: { description: "Poll deleted" },
    401: ProblemResponse,
    403: ProblemResponse,
    404: ProblemResponse,
  },
});

registerRoute({
  method: "post",
  path: "/api/v1/polls/{id}/close",
  summary: "Close poll now",
  tags: ["Polls"],
  request: { params: IdOrCodeParamSchema, headers: AdminKeyHeaderSchema },
  responses: {
    200: {
      description: "Poll closed",
      content: { "application/json": { schema: z.object({ data: PollAdminSchema }) } },
    },
    401: ProblemResponse,
    403: ProblemResponse,
    404: ProblemResponse,
  },
});

registerRoute({
  method: "post",
  path: "/api/v1/polls/{id}/reopen",
  summary: "Reopen poll",
  tags: ["Polls"],
  request: {
    params: IdOrCodeParamSchema,
    headers: AdminKeyHeaderSchema,
    body: {
      required: false,
      content: {
        "application/json": { schema: z.object({ closesAt: IsoDateSchema.optional() }) },
      },
    },
  },
  responses: {
    200: {
      description: "Poll reopened",
      content: { "application/json": { schema: z.object({ data: PollAdminSchema }) } },
    },
    401: ProblemResponse,
    403: ProblemResponse,
    404: ProblemResponse,
  },
});

registerRoute({
  method: "post",
  path: "/api/v1/polls/{id}/votes",
  summary: "Cast a vote",
  tags: ["Votes"],
  request: {
    params: IdOrCodeParamSchema,
    headers: z.object({ "Idempotency-Key": z.string().min(16).max(64).optional() }),
    body: { required: true, content: { "application/json": { schema: CastVoteInputSchema } } },
  },
  responses: {
    201: {
      description: "Vote recorded",
      content: { "application/json": { schema: z.object({ data: CastVoteResultSchema }) } },
    },
    401: ProblemResponse,
    404: ProblemResponse,
    409: ProblemResponse,
    422: ProblemResponse,
    429: ProblemResponse,
  },
});

registerRoute({
  method: "get",
  path: "/api/v1/polls/{id}/results",
  summary: "Get results snapshot",
  tags: ["Votes"],
  request: { params: IdOrCodeParamSchema },
  responses: {
    200: {
      description: "Results snapshot",
      content: { "application/json": { schema: z.object({ data: ResultsSnapshotSchema }) } },
    },
    304: { description: "Not Modified" },
    403: ProblemResponse,
    404: ProblemResponse,
  },
});

registerRoute({
  method: "get",
  path: "/api/v1/polls/{id}/stream",
  summary: "Subscribe to live SSE events",
  tags: ["Realtime"],
  request: { params: IdOrCodeParamSchema },
  responses: {
    200: { description: "text/event-stream" },
    404: ProblemResponse,
    429: ProblemResponse,
  },
});

registerRoute({
  method: "get",
  path: "/api/v1/polls/{id}/export",
  summary: "Export poll results",
  tags: ["Export"],
  request: {
    params: IdOrCodeParamSchema,
    headers: AdminKeyHeaderSchema,
    query: z.object({ format: z.enum(["csv", "json", "xlsx"]).default("csv") }),
  },
  responses: {
    200: { description: "Exported file or JSON payload" },
    401: ProblemResponse,
    403: ProblemResponse,
    404: ProblemResponse,
  },
});

registerRoute({
  method: "get",
  path: "/api/v1/polls/{id}/insights",
  summary: "Get poll analytics",
  tags: ["Insights"],
  request: {
    params: IdOrCodeParamSchema,
    headers: AdminKeyHeaderSchema,
    query: z.object({
      granularity: z.enum(["minute", "hour", "day"]).default("hour"),
    }),
  },
  responses: {
    200: {
      description: "Analytics summary",
      content: { "application/json": { schema: z.object({ data: z.record(z.unknown()) }) } },
    },
    401: ProblemResponse,
    403: ProblemResponse,
    404: ProblemResponse,
  },
});

registerRoute({
  method: "post",
  path: "/api/v1/polls/{id}/reports",
  summary: "Report a poll",
  tags: ["Moderation"],
  request: {
    params: IdOrCodeParamSchema,
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z.object({
            reason: z.enum(["SPAM", "HARASSMENT", "HATE_SPEECH", "MISINFORMATION", "OTHER"]),
            note: z.string().max(500).optional(),
          }),
        },
      },
    },
  },
  responses: {
    201: {
      description: "Report submitted",
      content: {
        "application/json": { schema: z.object({ data: z.object({ id: z.string() }) }) },
      },
    },
    404: ProblemResponse,
    422: ProblemResponse,
    429: ProblemResponse,
  },
});

registerRoute({
  method: "get",
  path: "/api/v1/templates",
  summary: "List public poll templates",
  tags: ["Templates"],
  request: {
    query: z.object({
      category: z.string().optional(),
      q: z.string().optional(),
    }),
  },
  responses: {
    200: {
      description: "List of public templates",
      content: {
        "application/json": {
          schema: z.object({ data: z.array(z.record(z.unknown())) }),
        },
      },
    },
  },
});

registerRoute({
  method: "post",
  path: "/api/v1/polls/{id}/rounds",
  summary: "Start a timed round",
  tags: ["Rounds"],
  request: {
    params: IdOrCodeParamSchema,
    headers: AdminKeyHeaderSchema,
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z.object({
            durationSec: z.number().int().min(5).max(300),
            revealDelaySec: z.number().int().min(0).max(10).default(3),
          }),
        },
      },
    },
  },
  responses: {
    201: {
      description: "Round started",
      content: { "application/json": { schema: z.object({ data: z.record(z.unknown()) }) } },
    },
    401: ProblemResponse,
    403: ProblemResponse,
    404: ProblemResponse,
  },
});

registerRoute({
  method: "post",
  path: "/api/v1/polls/{id}/duplicate",
  summary: "Duplicate a poll",
  tags: ["Polls"],
  request: {
    params: IdOrCodeParamSchema,
    headers: AdminKeyHeaderSchema,
  },
  responses: {
    201: {
      description: "Duplicated poll created",
      content: { "application/json": { schema: z.object({ data: PollAdminSchema }) } },
    },
    401: ProblemResponse,
    403: ProblemResponse,
    404: ProblemResponse,
  },
});

registerRoute({
  method: "post",
  path: "/api/v1/polls/{id}/restore",
  summary: "Restore a soft-deleted poll",
  tags: ["Polls"],
  request: {
    params: IdOrCodeParamSchema,
    headers: AdminKeyHeaderSchema,
  },
  responses: {
    200: {
      description: "Poll restored",
      content: { "application/json": { schema: z.object({ data: PollAdminSchema }) } },
    },
    401: ProblemResponse,
    403: ProblemResponse,
    404: ProblemResponse,
    410: ProblemResponse,
  },
});

registerRoute({
  method: "get",
  path: "/api/v1/polls/{id}/audit",
  summary: "Get poll activity audit log",
  tags: ["Polls"],
  request: {
    params: IdOrCodeParamSchema,
    headers: AdminKeyHeaderSchema,
  },
  responses: {
    200: {
      description: "Audit log entries",
      content: { "application/json": { schema: z.object({ data: z.array(AuditLogEntrySchema) }) } },
    },
    401: ProblemResponse,
    403: ProblemResponse,
    404: ProblemResponse,
  },
});

registerRoute({
  method: "get",
  path: "/api/v1/me/stream",
  summary: "Multiplexed SSE stream for dashboard open polls",
  tags: ["Realtime"],
  responses: {
    200: {
      description: "text/event-stream",
      content: { "text/event-stream": { schema: z.string() } },
    },
    401: ProblemResponse,
  },
});

registerRoute({
  method: "get",
  path: "/api/v1/polls/{id}/card",
  summary: "Render shareable PNG or SVG result card",
  tags: ["Share"],
  request: {
    params: IdOrCodeParamSchema,
    query: z.object({
      format: z.enum(["png", "svg"]).default("png"),
      ratio: z.enum(["1:1", "9:16", "16:9"]).default("16:9"),
    }),
  },
  responses: {
    200: {
      description: "Rendered result card image",
      content: {
        "image/png": { schema: z.string() },
        "image/svg+xml": { schema: z.string() },
      },
    },
    403: ProblemResponse,
    404: ProblemResponse,
  },
});

registerRoute({
  method: "post",
  path: "/api/v1/templates",
  summary: "Save a custom poll template",
  tags: ["Templates"],
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z.object({
            title: z.string(),
            category: z.string(),
            pollId: z.string().optional(),
            isPublic: z.boolean().optional(),
          }),
        },
      },
    },
  },
  responses: {
    201: {
      description: "Template created",
      content: { "application/json": { schema: z.object({ data: z.record(z.unknown()) }) } },
    },
    401: ProblemResponse,
    403: ProblemResponse,
    422: ProblemResponse,
  },
});

registerRoute({
  method: "get",
  path: "/api/v1/me/templates",
  summary: "List my saved templates",
  tags: ["Templates"],
  responses: {
    200: {
      description: "User templates",
      content: { "application/json": { schema: z.object({ data: z.array(z.record(z.unknown())) }) } },
    },
    401: ProblemResponse,
  },
});

registerRoute({
  method: "delete",
  path: "/api/v1/templates/{id}",
  summary: "Delete one of my saved templates",
  tags: ["Templates"],
  request: { params: IdOrCodeParamSchema },
  responses: {
    204: { description: "Deleted" },
    401: ProblemResponse,
    403: ProblemResponse,
    404: ProblemResponse,
  },
});

registerRoute({
  method: "get",
  path: "/api/v1/sets",
  summary: "List my presenter poll sets",
  tags: ["Presenter"],
  responses: {
    200: {
      description: "Poll sets owned by viewer",
      content: { "application/json": { schema: z.object({ data: z.array(z.record(z.unknown())) }) } },
    },
    401: ProblemResponse,
  },
});

registerRoute({
  method: "post",
  path: "/api/v1/sets",
  summary: "Create an ordered poll set for presenter mode",
  tags: ["Presenter"],
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z.object({
            title: z.string().min(2).max(120),
            pollIds: z.array(z.string()).min(1).max(30),
          }),
        },
      },
    },
  },
  responses: {
    201: {
      description: "Created poll set",
      content: { "application/json": { schema: z.object({ data: z.record(z.unknown()) }) } },
    },
    401: ProblemResponse,
    422: ProblemResponse,
  },
});

registerRoute({
  method: "get",
  path: "/api/v1/sets/{id}",
  summary: "Get poll set details and ordered polls",
  tags: ["Presenter"],
  request: { params: IdOrCodeParamSchema },
  responses: {
    200: {
      description: "Poll set details",
      content: { "application/json": { schema: z.object({ data: z.record(z.unknown()) }) } },
    },
    404: ProblemResponse,
  },
});

registerRoute({
  method: "post",
  path: "/api/v1/sets/{id}/advance",
  summary: "Advance a poll set and broadcast a set SSE event",
  tags: ["Presenter"],
  request: {
    params: IdOrCodeParamSchema,
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z.object({
            currentPollId: z.string(),
            targetPollId: z.string(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "Poll set advanced",
      content: { "application/json": { schema: z.object({ data: z.record(z.unknown()) }) } },
    },
    401: ProblemResponse,
    403: ProblemResponse,
    404: ProblemResponse,
  },
});

registerRoute({
  method: "post",
  path: "/api/v1/polls/{id}/answers/{answerId}/upvote",
  summary: "Upvote a free-text poll answer (once per voter)",
  tags: ["Votes"],
  request: {
    params: z.object({ id: z.string(), answerId: z.string() }),
  },
  responses: {
    200: {
      description: "Answer upvoted",
      content: { "application/json": { schema: z.object({ data: z.record(z.unknown()) }) } },
    },
    403: ProblemResponse,
    404: ProblemResponse,
    409: ProblemResponse,
  },
});

registerRoute({
  method: "patch",
  path: "/api/v1/polls/{id}/answers/{answerId}",
  summary: "Hide or unhide a free-text answer (owner or X-Admin-Key)",
  tags: ["Moderation"],
  request: {
    params: z.object({ id: z.string(), answerId: z.string() }),
    headers: AdminKeyHeaderSchema,
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z.object({ hidden: z.boolean() }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "Answer moderated",
      content: { "application/json": { schema: z.object({ data: z.record(z.unknown()) }) } },
    },
    401: ProblemResponse,
    403: ProblemResponse,
    404: ProblemResponse,
  },
});

registerRoute({
  method: "get",
  path: "/api/v1/polls/{id}/rounds",
  summary: "List timed rounds for a poll",
  tags: ["Rounds"],
  request: { params: IdOrCodeParamSchema },
  responses: {
    200: {
      description: "List of rounds",
      content: { "application/json": { schema: z.object({ data: z.array(z.record(z.unknown())) }) } },
    },
    404: ProblemResponse,
  },
});

registerRoute({
  method: "post",
  path: "/api/v1/rounds/{roundId}/end",
  summary: "End an active timed round early and reveal results",
  tags: ["Rounds"],
  request: {
    params: z.object({ roundId: z.string() }),
    headers: AdminKeyHeaderSchema,
  },
  responses: {
    200: {
      description: "Round revealed",
      content: { "application/json": { schema: z.object({ data: z.record(z.unknown()) }) } },
    },
    401: ProblemResponse,
    403: ProblemResponse,
    404: ProblemResponse,
  },
});

registerRoute({
  method: "get",
  path: "/api/v1/polls/{id}/leaderboard",
  summary: "Get quiz leaderboard (top 20 + viewer row)",
  tags: ["Rounds"],
  request: { params: IdOrCodeParamSchema },
  responses: {
    200: {
      description: "Leaderboard",
      content: { "application/json": { schema: z.object({ data: z.record(z.unknown()) }) } },
    },
    404: ProblemResponse,
  },
});

registerRoute({
  method: "post",
  path: "/api/v1/embed/token",
  summary: "Issue a short-lived signed embed voting token (24h)",
  tags: ["Embed"],
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z.object({ pollId: z.string() }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "Embed token issued",
      content: {
        "application/json": {
          schema: z.object({
            data: z.object({ token: z.string(), expiresAt: z.string() }),
          }),
        },
      },
    },
    403: ProblemResponse,
    404: ProblemResponse,
  },
});

registerRoute({
  method: "get",
  path: "/api/v1/admin/reports",
  summary: "List poll abuse reports for admin review",
  tags: ["Moderation"],
  responses: {
    200: {
      description: "Reports queue",
      content: { "application/json": { schema: z.object({ data: z.array(z.record(z.unknown())) }) } },
    },
    401: ProblemResponse,
    403: ProblemResponse,
  },
});

registerRoute({
  method: "post",
  path: "/api/v1/admin/reports/{reportId}/action",
  summary: "Dismiss report, hide poll, or ban creator",
  tags: ["Moderation"],
  request: {
    params: z.object({ reportId: z.string() }),
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z.object({ action: z.enum(["DISMISS", "HIDE_POLL", "BAN_CREATOR"]) }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "Action applied",
      content: { "application/json": { schema: z.object({ data: z.record(z.unknown()) }) } },
    },
    401: ProblemResponse,
    403: ProblemResponse,
    404: ProblemResponse,
  },
});

registerRoute({
  method: "post",
  path: "/api/v1/polls/{id}/suspicious-votes",
  summary: "Flag clustered suspicious votes without deleting and recompute counts",
  tags: ["Moderation"],
  request: {
    params: IdOrCodeParamSchema,
    headers: AdminKeyHeaderSchema,
  },
  responses: {
    200: {
      description: "Suspicious votes flagged",
      content: { "application/json": { schema: z.object({ data: z.record(z.unknown()) }) } },
    },
    401: ProblemResponse,
    403: ProblemResponse,
    404: ProblemResponse,
  },
});

registerRoute({
  method: "post",
  path: "/api/v1/polls/{id}/view",
  summary: "Record an anonymous unique page view via Redis HyperLogLog",
  tags: ["Insights"],
  request: { params: IdOrCodeParamSchema },
  responses: {
    200: {
      description: "View recorded (or skipped for DNT/GPC)",
      content: { "application/json": { schema: z.object({ data: z.object({ counted: z.boolean() }) }) } },
    },
    404: ProblemResponse,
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
