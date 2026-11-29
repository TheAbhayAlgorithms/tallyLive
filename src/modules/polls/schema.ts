import { z } from "zod";

export const pollStatusSchema = z.enum(["OPEN", "CLOSED"]);
export type PollStatus = z.infer<typeof pollStatusSchema>;

export const pollOptionSchema = z.object({
  id: z.string(),
  label: z.string(),
  position: z.number().int().nonnegative(),
  voteCount: z.number().int().nonnegative(),
  percentage: z.number().min(0).max(100),
});

export type PollOptionDto = z.infer<typeof pollOptionSchema>;

export const createPollSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, "Question must be at least 3 characters")
    .max(200, "Question must be 200 characters or fewer"),
  description: z
    .string()
    .trim()
    .max(500, "Description must be 500 characters or fewer")
    .optional(),
  options: z
    .array(
      z
        .string()
        .trim()
        .min(1, "Option cannot be empty")
        .max(120, "Option must be 120 characters or fewer"),
    )
    .min(2, "Provide at least 2 options")
    .max(10, "Maximum 10 options allowed")
    .refine(
      (opts) => new Set(opts.map((o) => o.toLowerCase())).size === opts.length,
      "Options must be unique",
    ),
  allowMultiple: z.boolean().default(false),
  expiresInMinutes: z
    .number()
    .int()
    .min(1, "Expiry must be at least 1 minute")
    .max(43_200, "Expiry cannot exceed 30 days")
    .optional(),
});

export type CreatePollInput = z.infer<typeof createPollSchema>;

export const updatePollSchema = z.object({
  status: z.literal("CLOSED"),
});

export type UpdatePollInput = z.infer<typeof updatePollSchema>;

export const pollListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().min(1).optional(),
});

export type PollListQuery = z.infer<typeof pollListQuerySchema>;

export const pollDtoSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  status: pollStatusSchema,
  allowMultiple: z.boolean(),
  totalVotes: z.number().int().nonnegative(),
  expiresAt: z.string().nullable(),
  closedAt: z.string().nullable(),
  createdAt: z.string(),
  creatorId: z.string().nullable(),
  options: z.array(pollOptionSchema),
});

export type PollDto = z.infer<typeof pollDtoSchema>;

export const pollResultsDtoSchema = z.object({
  pollId: z.string(),
  slug: z.string(),
  status: pollStatusSchema,
  totalVotes: z.number().int().nonnegative(),
  updatedAt: z.string(),
  options: z.array(pollOptionSchema),
});

export type PollResultsDto = z.infer<typeof pollResultsDtoSchema>;

export const paginatedPollsMetaSchema = z.object({
  limit: z.number().int(),
  nextCursor: z.string().nullable(),
  hasMore: z.boolean(),
});

export type PaginatedPollsMeta = z.infer<typeof paginatedPollsMetaSchema>;
