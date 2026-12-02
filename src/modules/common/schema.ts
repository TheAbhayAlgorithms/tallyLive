import { extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";

extendZodWithOpenApi(z);

/**
 * Strips ASCII control characters, zero-width characters, collapses whitespace,
 * trims, and applies Unicode NFKC normalization.
 */
export function sanitizeText(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, "")
    .replace(/[\u200B-\u200D\uFEFF\u2060]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function cleanText(min = 1, max = 300) {
  return z
    .string()
    .transform((val) => sanitizeText(val))
    .pipe(
      z
        .string()
        .min(min, `Must be at least ${min} character${min === 1 ? "" : "s"}`)
        .max(max, `Must be at most ${max} characters`),
    );
}

export const PollIdSchema = z
  .string()
  .min(1, "ID is required")
  .refine(
    (val) =>
      /^[cC][^\s-]{8,}$/.test(val) ||
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val),
    "Must be a valid CUID or UUID",
  )
  .openapi({ description: "CUID or UUID identifier", example: "cm3x9a1b20000abc123def456" });

export type PollId = z.infer<typeof PollIdSchema>;

export const PollCodeSchema = z
  .string()
  .regex(/^[1-9A-HJ-NP-Za-km-z]{7}$/, "Must be a 7-character base58 poll code")
  .openapi({ description: "7-character base58 short code", example: "7Kp9mQx" });

export type PollCode = z.infer<typeof PollCodeSchema>;

export const IsoDateSchema = z
  .string()
  .datetime({ offset: true, message: "Must be an ISO-8601 datetime with timezone offset" })
  .transform((val) => new Date(val))
  .openapi({ type: "string", format: "date-time", example: "2026-12-01T12:00:00Z" });

export type IsoDate = z.infer<typeof IsoDateSchema>;

export const CursorSchema = z
  .string()
  .regex(/^[A-Za-z0-9_.-]{1,256}$/, "Invalid pagination cursor")
  .openapi({ description: "Opaque signed base64url cursor" });

export type Cursor = z.infer<typeof CursorSchema>;

export const LimitSchema = z.coerce
  .number()
  .int()
  .min(1, "Limit must be at least 1")
  .max(100, "Limit must be at most 100")
  .default(20);

export type Limit = z.infer<typeof LimitSchema>;

export const ProblemFieldErrorSchema = z.object({
  path: z.string(),
  message: z.string(),
  code: z.string(),
});

export type ProblemFieldError = z.infer<typeof ProblemFieldErrorSchema>;

export const ProblemDetailsSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  code: z.string(),
  detail: z.string(),
  requestId: z.string(),
  errors: z.array(ProblemFieldErrorSchema).optional(),
});

export type ProblemDetails = z.infer<typeof ProblemDetailsSchema>;

export interface Pagination<T> {
  data: T[];
  meta: {
    nextCursor: string | null;
    limit: number;
  };
}

export function createPaginationSchema<T extends z.ZodTypeAny>(itemSchema: T) {
  return z.object({
    data: z.array(itemSchema),
    meta: z.object({
      nextCursor: z.string().nullable(),
      limit: z.number().int(),
    }),
  });
}
