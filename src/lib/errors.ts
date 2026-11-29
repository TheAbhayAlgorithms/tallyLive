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
  public readonly status: number;
  public readonly code: string;
  public readonly type: string;
  public readonly title: string;
  public readonly errors: FieldError[];

  constructor(params: {
    status: number;
    code: string;
    title: string;
    detail: string;
    type?: string;
    errors?: FieldError[];
  }) {
    super(params.detail);
    this.name = "AppError";
    this.status = params.status;
    this.code = params.code;
    this.title = params.title;
    this.type = params.type ?? `https://pollpulse.dev/errors/${params.code.toLowerCase()}`;
    this.errors = params.errors ?? [];
  }
}

export class ValidationError extends AppError {
  constructor(detail: string, errors: FieldError[] = []) {
    super({
      status: 400,
      code: "VALIDATION_ERROR",
      title: "Validation Failed",
      detail,
      errors,
    });
  }
}

export class UnauthorizedError extends AppError {
  constructor(detail = "Authentication is required") {
    super({
      status: 401,
      code: "UNAUTHORIZED",
      title: "Unauthorized",
      detail,
    });
  }
}

export class ForbiddenError extends AppError {
  constructor(detail = "You do not have permission to perform this action") {
    super({
      status: 403,
      code: "FORBIDDEN",
      title: "Forbidden",
      detail,
    });
  }
}

export class NotFoundError extends AppError {
  constructor(detail = "Resource not found") {
    super({
      status: 404,
      code: "NOT_FOUND",
      title: "Not Found",
      detail,
    });
  }
}

export class ConflictError extends AppError {
  constructor(detail: string, code = "CONFLICT") {
    super({
      status: 409,
      code,
      title: "Conflict",
      detail,
    });
  }
}

export class GoneError extends AppError {
  constructor(detail: string, code = "POLL_CLOSED") {
    super({
      status: 410,
      code,
      title: "Poll Closed",
      detail,
    });
  }
}

export class RateLimitError extends AppError {
  public readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number, detail = "Too many requests. Please try again later.") {
    super({
      status: 429,
      code: "RATE_LIMIT_EXCEEDED",
      title: "Too Many Requests",
      detail,
    });
    this.retryAfterSeconds = retryAfterSeconds;
  }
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
      detail: err.message,
      requestId,
      errors: err.errors,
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
