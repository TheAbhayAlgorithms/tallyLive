import { z } from "zod";

export const fieldErrorSchema = z.object({
  field: z.string(),
  message: z.string(),
  code: z.string().optional(),
});

export type FieldError = z.infer<typeof fieldErrorSchema>;

export const problemJsonSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  code: z.string(),
  detail: z.string(),
  requestId: z.string(),
  errors: z.array(fieldErrorSchema),
});

export type ProblemJson = z.infer<typeof problemJsonSchema>;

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
    this.type = params.type ?? `https://pollpulse.dev/errors/${params.code.toLowerCase()}`;
    this.retryAfterSeconds = params.retryAfterSeconds;
  }
}

export function validation(detail: string, fieldErrors: FieldError[] = []): AppError {
  return new AppError({
    code: "VALIDATION_ERROR",
    status: 400,
    title: "Validation Failed",
    detail,
    fieldErrors,
  });
}

export function unauthorized(detail = "Authentication is required"): AppError {
  return new AppError({
    code: "UNAUTHORIZED",
    status: 401,
    title: "Unauthorized",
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

export function notFound(detail = "Resource not found"): AppError {
  return new AppError({
    code: "NOT_FOUND",
    status: 404,
    title: "Not Found",
    detail,
  });
}

export function conflict(detail: string, code = "CONFLICT"): AppError {
  return new AppError({
    code,
    status: 409,
    title: "Conflict",
    detail,
  });
}

export function rateLimited(
  retryAfterSeconds = 60,
  detail = "Too many requests. Please try again later.",
): AppError {
  return new AppError({
    code: "RATE_LIMIT_EXCEEDED",
    status: 429,
    title: "Too Many Requests",
    detail,
    retryAfterSeconds,
  });
}

export function zodErrorToFieldErrors(error: z.ZodError): FieldError[] {
  return error.issues.map((issue) => ({
    field: issue.path.join(".") || "body",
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
      errors: err.fieldErrors,
    };
  }

  if (err instanceof z.ZodError) {
    return {
      type: "https://pollpulse.dev/errors/validation_error",
      title: "Validation Failed",
      status: 400,
      code: "VALIDATION_ERROR",
      detail: "Request validation failed",
      requestId,
      errors: zodErrorToFieldErrors(err),
    };
  }

  return {
    type: "https://pollpulse.dev/errors/internal_error",
    title: "Internal Server Error",
    status: 500,
    code: "INTERNAL_ERROR",
    detail: "An unexpected error occurred",
    requestId,
    errors: [],
  };
}
