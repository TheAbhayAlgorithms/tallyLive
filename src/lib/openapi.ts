import {
  OpenAPIRegistry,
  OpenApiGeneratorV31,
  extendZodWithOpenApi,
} from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { problemJsonSchema } from "@/lib/errors";
import { registerUserSchema, userProfileSchema } from "@/modules/auth/schema";
import {
  createPollSchema,
  paginatedPollsMetaSchema,
  pollDtoSchema,
  pollListQuerySchema,
  pollResultsDtoSchema,
  updatePollSchema,
} from "@/modules/polls/schema";
import { castVoteSchema, voteReceiptSchema } from "@/modules/votes/schema";

extendZodWithOpenApi(z);

export function buildOpenApiDocument() {
  const registry = new OpenAPIRegistry();

  const ProblemResponse = {
    description: "RFC 9457 Problem Details",
    content: {
      "application/problem+json": {
        schema: problemJsonSchema,
      },
    },
  };

  registry.register("ProblemJson", problemJsonSchema);
  registry.register("CreatePollInput", createPollSchema);
  registry.register("UpdatePollInput", updatePollSchema);
  registry.register("Poll", pollDtoSchema);
  registry.register("PollResults", pollResultsDtoSchema);
  registry.register("CastVoteInput", castVoteSchema);
  registry.register("VoteReceipt", voteReceiptSchema);
  registry.register("RegisterUserInput", registerUserSchema);
  registry.register("UserProfile", userProfileSchema);

  registry.registerPath({
    method: "get",
    path: "/api/v1/health",
    summary: "Health check",
    tags: ["System"],
    responses: {
      200: {
        description: "Service health status",
        content: {
          "application/json": {
            schema: z.object({
              data: z.object({
                status: z.enum(["ok", "degraded"]),
                database: z.enum(["up", "down"]),
                redis: z.enum(["up", "down"]),
                timestamp: z.string(),
              }),
            }),
          },
        },
      },
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/v1/auth/register",
    summary: "Register a creator account",
    tags: ["Auth"],
    request: {
      body: {
        required: true,
        content: { "application/json": { schema: registerUserSchema } },
      },
    },
    responses: {
      201: {
        description: "Created creator profile",
        content: {
          "application/json": { schema: z.object({ data: userProfileSchema }) },
        },
      },
      400: ProblemResponse,
      409: ProblemResponse,
      429: ProblemResponse,
    },
  });

  registry.registerPath({
    method: "get",
    path: "/api/v1/polls",
    summary: "List creator polls with cursor pagination",
    tags: ["Polls"],
    request: {
      query: pollListQuerySchema,
    },
    responses: {
      200: {
        description: "Paginated list of polls",
        content: {
          "application/json": {
            schema: z.object({
              data: z.array(pollDtoSchema),
              meta: paginatedPollsMetaSchema,
            }),
          },
        },
      },
      401: ProblemResponse,
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/v1/polls",
    summary: "Create a new poll",
    tags: ["Polls"],
    request: {
      headers: z.object({
        "Idempotency-Key": z.string().optional(),
      }),
      body: {
        required: true,
        content: { "application/json": { schema: createPollSchema } },
      },
    },
    responses: {
      201: {
        description: "Poll created",
        content: {
          "application/json": { schema: z.object({ data: pollDtoSchema }) },
        },
      },
      400: ProblemResponse,
      401: ProblemResponse,
      429: ProblemResponse,
    },
  });

  registry.registerPath({
    method: "get",
    path: "/api/v1/polls/{id}",
    summary: "Get poll by ID or slug",
    tags: ["Polls"],
    request: {
      params: z.object({ id: z.string() }),
    },
    responses: {
      200: {
        description: "Poll details",
        content: {
          "application/json": { schema: z.object({ data: pollDtoSchema }) },
        },
      },
      404: ProblemResponse,
    },
  });

  registry.registerPath({
    method: "patch",
    path: "/api/v1/polls/{id}",
    summary: "Close a poll",
    tags: ["Polls"],
    request: {
      params: z.object({ id: z.string() }),
      body: {
        required: true,
        content: { "application/json": { schema: updatePollSchema } },
      },
    },
    responses: {
      200: {
        description: "Poll closed",
        content: {
          "application/json": { schema: z.object({ data: pollDtoSchema }) },
        },
      },
      401: ProblemResponse,
      403: ProblemResponse,
      404: ProblemResponse,
    },
  });

  registry.registerPath({
    method: "get",
    path: "/api/v1/polls/{id}/results",
    summary: "Get poll results (supports ETag / If-None-Match)",
    tags: ["Polls"],
    request: {
      params: z.object({ id: z.string() }),
    },
    responses: {
      200: {
        description: "Current poll results",
        content: {
          "application/json": { schema: z.object({ data: pollResultsDtoSchema }) },
        },
      },
      304: { description: "Not Modified" },
      404: ProblemResponse,
    },
  });

  registry.registerPath({
    method: "get",
    path: "/api/v1/polls/{id}/stream",
    summary: "Subscribe to live poll results via Server-Sent Events",
    tags: ["Polls"],
    request: {
      params: z.object({ id: z.string() }),
    },
    responses: {
      200: {
        description: "SSE event stream (text/event-stream)",
      },
      404: ProblemResponse,
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/v1/polls/{id}/votes",
    summary: "Cast a vote on a poll",
    tags: ["Votes"],
    request: {
      params: z.object({ id: z.string() }),
      headers: z.object({
        "Idempotency-Key": z.string().optional(),
      }),
      body: {
        required: true,
        content: { "application/json": { schema: castVoteSchema } },
      },
    },
    responses: {
      201: {
        description: "Vote recorded",
        content: {
          "application/json": { schema: z.object({ data: voteReceiptSchema }) },
        },
      },
      400: ProblemResponse,
      404: ProblemResponse,
      409: ProblemResponse,
      410: ProblemResponse,
      429: ProblemResponse,
    },
  });

  const generator = new OpenApiGeneratorV31(registry.definitions);
  return generator.generateDocument({
    openapi: "3.1.0",
    info: {
      title: "PollPulse API",
      version: "1.0.0",
      description: "Real-time polling API with SSE live updates, idempotency, and rate limiting.",
    },
    servers: [{ url: "/" }],
  });
}
