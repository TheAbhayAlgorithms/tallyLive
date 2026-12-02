import { z } from "zod";

export const fieldErrorSchema = z.object({
  path: z.string(),
  message: z.string(),
  code: z.string(),
});

export type FieldError = z.infer<typeof fieldErrorSchema>;

export const problemJsonSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  code: z.string(),
  detail: z.string(),
  requestId: z.string(),
  errors: z.array(fieldErrorSchema).optional(),
});

export type ProblemJson = z.infer<typeof problemJsonSchema>;

export const ERROR_CODES = [
  "VALIDATION_FAILED",
  "CONTENT_REJECTED",
  "POLL_NOT_FOUND",
  "POLL_CLOSED",
  "POLL_NOT_OPEN_YET",
  "ALREADY_VOTED",
  "LOGIN_REQUIRED",
  "FORBIDDEN",
  "OPTION_INVALID",
  "TOO_MANY_SELECTIONS",
  "RATE_LIMITED",
  "IDEMPOTENCY_CONFLICT",
  "RESULTS_HIDDEN",
  "PAYLOAD_TOO_LARGE",
  "UNSUPPORTED_MEDIA_TYPE",
  "BAD_REQUEST",
  "POLL_DELETED",
  "NOT_IMPLEMENTED",
  "INTERNAL",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export class AppError extends Error {
  public readonly code: string;
  public readonly status: number;
  public readonly detail: string;
  public readonly fieldErrors: FieldError[];
  public readonly title: string;
  public readonly type: string;
  public readonly retryAfterSeconds?: number;

  constructor(params: {
    code: string;
    status: number;
    detail: string;
    fieldErrors?: FieldError[];
    title?: string;
    type?: string;
    retryAfterSeconds?: number;
  }) {
    super(params.detail);
    this.name = "AppError";
    this.code = params.code;
    this.status = params.status;
    this.detail = params.detail;
    this.fieldErrors = params.fieldErrors ?? [];
    this.title = params.title ?? params.code;
    this.type = params.type ?? `https://pollpulse.dev/errors/${params.code}`;
    this.retryAfterSeconds = params.retryAfterSeconds;
  }
}

export function badRequest(detail = "Malformed request"): AppError {
  return new AppError({
    code: "BAD_REQUEST",
    status: 400,
    title: "Bad Request",
    detail,
  });
}

export function validation(detail = "Validation failed", fieldErrors: FieldError[] = []): AppError {
  return new AppError({
    code: "VALIDATION_FAILED",
    status: 422,
    title: "Validation Failed",
    detail,
    fieldErrors,
  });
}

export function unauthorized(detail = "Login is required"): AppError {
  return new AppError({
    code: "LOGIN_REQUIRED",
    status: 401,
    title: "Login Required",
    detail,
  });
}

export function forbidden(detail = "You do not have permission to perform this action"): AppError {
  return new AppError({
    code: "FORBIDDEN",
    status: 403,
    title: "Forbidden",
    detail,
  });
}

export function notFound(detail = "Poll not found", code = "POLL_NOT_FOUND"): AppError {
  return new AppError({
    code,
    status: 404,
    title: "Not Found",
    detail,
  });
}

export function conflict(detail: string, code = "ALREADY_VOTED"): AppError {
  return new AppError({
    code,
    status: 409,
    title: "Conflict",
    detail,
  });
}

export function gone(detail = "Poll has been deleted"): AppError {
  return new AppError({
    code: "POLL_DELETED",
    status: 410,
    title: "Gone",
    detail,
  });
}

export function payloadTooLarge(detail = "Request body exceeds 16 KB limit"): AppError {
  return new AppError({
    code: "PAYLOAD_TOO_LARGE",
    status: 413,
    title: "Payload Too Large",
    detail,
  });
}

export function unsupportedMediaType(detail = "Content-Type must be application/json"): AppError {
  return new AppError({
    code: "UNSUPPORTED_MEDIA_TYPE",
    status: 415,
    title: "Unsupported Media Type",
    detail,
  });
}

export function rateLimited(
  retryAfterSeconds = 60,
  detail = "Too many requests. Please try again later.",
): AppError {
  return new AppError({
    code: "RATE_LIMITED",
    status: 429,
    title: "Too Many Requests",
    detail,
    retryAfterSeconds,
  });
}

export function notImplemented(detail = "This endpoint is not implemented yet"): AppError {
  return new AppError({
    code: "NOT_IMPLEMENTED",
    status: 501,
    title: "Not Implemented",
    detail,
  });
}

export function zodErrorToFieldErrors(error: z.ZodError): FieldError[] {
  return error.issues.map((issue) => ({
    path: issue.path.join(".") || "body",
    message: issue.message,
    code: issue.code,
  }));
}

export function toProblemJson(err: unknown, requestId: string): ProblemJson {
  if (err instanceof AppError) {
    return {
      type: err.type,
      title: err.title,
      status: err.status,
      code: err.code,
      detail: err.detail,
      requestId,
      ...(err.fieldErrors.length > 0 ? { errors: err.fieldErrors } : {}),
    };
  }

  if (err instanceof z.ZodError) {
    return {
      type: "https://pollpulse.dev/errors/VALIDATION_FAILED",
      title: "Validation Failed",
      status: 422,
      code: "VALIDATION_FAILED",
      detail: "Request validation failed",
      requestId,
      errors: zodErrorToFieldErrors(err),
    };
  }

  return {
    type: "https://pollpulse.dev/errors/INTERNAL",
    title: "Internal Server Error",
    status: 500,
    code: "INTERNAL",
    detail: "An unexpected error occurred",
    requestId,
  };
}
