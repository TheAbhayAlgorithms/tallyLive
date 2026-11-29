import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import type { z } from "zod";
import { AppError, toProblemJson, validation } from "@/lib/errors";

export interface RequestContext {
  requestId: string;
}

export interface ApiEnvelope<TData = unknown, TMeta = Record<string, unknown>> {
  data: TData;
  meta?: TMeta;
  status?: number;
  headers?: Record<string, string>;
}

export function getRequestId(req: NextRequest): string {
  const incoming = req.headers.get("x-request-id")?.trim();
  if (incoming && incoming.length <= 128) {
    return incoming;
  }
  return crypto.randomUUID();
}

export function ok<TData, TMeta = Record<string, unknown>>(
  data: TData,
  options?: {
    status?: number;
    meta?: TMeta;
    requestId?: string;
    headers?: Record<string, string>;
  },
): NextResponse {
  const headers = new Headers(options?.headers);
  if (options?.requestId) {
    headers.set("X-Request-Id", options.requestId);
  }

  const body = options?.meta ? { data, meta: options.meta } : { data };
  return NextResponse.json(body, {
    status: options?.status ?? 200,
    headers,
  });
}

export async function parseJsonBody<T = unknown>(req: NextRequest): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw validation("Request body must be valid JSON");
  }
}

export async function parseBody<T extends z.ZodTypeAny>(
  req: NextRequest,
  schema: T,
): Promise<z.infer<T>> {
  const raw = await parseJsonBody(req);
  return schema.parse(raw) as z.infer<T>;
}

export function parseQuery<T extends z.ZodTypeAny>(
  url: string | URL,
  schema: T,
): z.infer<T> {
  const parsedUrl = typeof url === "string" ? new URL(url) : url;
  const queryObj = Object.fromEntries(parsedUrl.searchParams.entries());
  return schema.parse(queryObj) as z.infer<T>;
}

export type HandlerResult = NextResponse | Response | ApiEnvelope;

export type RouteHandler<TParams = Record<string, string>> = (
  req: NextRequest,
  context: { params: Promise<TParams>; ctx: RequestContext },
) => Promise<HandlerResult>;

export function withHandler<TParams = Record<string, string>>(handler: RouteHandler<TParams>) {
  return async (
    req: NextRequest,
    routeContext: { params: Promise<TParams> },
  ): Promise<NextResponse | Response> => {
    const requestId = getRequestId(req);
    const ctx: RequestContext = { requestId };

    try {
      const result = await handler(req, { params: routeContext.params, ctx });

      if (result instanceof Response) {
        result.headers.set("X-Request-Id", requestId);
        return result;
      }

      return ok(result.data, {
        status: result.status ?? 200,
        meta: result.meta,
        requestId,
        headers: result.headers,
      });
    } catch (err) {
      const problem = toProblemJson(err, requestId);

      if (problem.status >= 500) {
        console.error(
          JSON.stringify({
            level: "error",
            requestId,
            method: req.method,
            path: req.nextUrl.pathname,
            status: problem.status,
            code: problem.code,
            error: err instanceof Error ? err.message : String(err),
          }),
        );
      }

      const headers = new Headers({
        "Content-Type": "application/problem+json",
        "X-Request-Id": requestId,
      });

      if (err instanceof AppError && err.retryAfterSeconds !== undefined) {
        headers.set("Retry-After", String(err.retryAfterSeconds));
      }

      return new NextResponse(JSON.stringify(problem), {
        status: problem.status,
        headers,
      });
    }
  };
}
