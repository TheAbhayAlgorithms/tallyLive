import { z } from "zod";
import {
  cleanText,
  IsoDateSchema,
  PollCodeSchema,
  PollIdSchema,
  sanitizeText,
} from "@/modules/common/schema";

export const POLL_TYPES = ["SINGLE", "MULTIPLE", "RANKED", "WORDCLOUD", "FREETEXT"] as const;
export const PollTypeSchema = z.enum(POLL_TYPES);
export type PollType = z.infer<typeof PollTypeSchema>;

export const POLL_STATUSES = ["DRAFT", "OPEN", "CLOSED"] as const;
export const PollStatusSchema = z.enum(POLL_STATUSES);
export type PollStatus = z.infer<typeof PollStatusSchema>;

export const RESULTS_VISIBILITIES = [
  "ALWAYS",
  "AFTER_VOTE",
  "AFTER_CLOSE",
  "CREATOR_ONLY",
] as const;
export const ResultsVisibilitySchema = z.enum(RESULTS_VISIBILITIES);
export type ResultsVisibility = z.infer<typeof ResultsVisibilitySchema>;

export const CreatePollOptionSchema = z.object({
  label: cleanText(1, 120),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Color must be a 6-digit hex code")
    .optional(),
  isCorrect: z.boolean().optional(),
});

export type CreatePollOption = z.infer<typeof CreatePollOptionSchema>;

const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;

export const CreatePollBaseSchema = z.object({
  question: cleanText(3, 300),
  description: z
    .string()
    .optional()
    .transform((val) => {
      if (val === undefined) return undefined;
      const cleaned = sanitizeText(val);
      return cleaned.length === 0 ? undefined : cleaned;
    })
    .pipe(z.string().max(1000, "Must be at most 1000 characters").optional()),
  type: PollTypeSchema,
  options: z.array(CreatePollOptionSchema).default([]),
  maxSelections: z.number().int().min(1).default(1),
  maxEntries: z.number().int().min(1).max(5).default(3),
  allowUpvotes: z.boolean().default(false),
  blockedTerms: z.array(cleanText(1, 60)).max(50).default([]),
  roundsMode: z.boolean().default(false),
  quizMode: z.boolean().default(false),
  roundDurationSec: z.number().int().min(5).max(300).default(30),
  revealDelaySec: z.number().int().min(0).max(10).default(3),
  resultsVisibility: ResultsVisibilitySchema.default("ALWAYS"),
  requireLogin: z.boolean().default(false),
  allowAnonymousName: z.boolean().default(false),
  opensAt: IsoDateSchema.optional(),
  closesAt: IsoDateSchema.optional(),
});

export const CreatePollInputSchema = CreatePollBaseSchema.superRefine((data, ctx) => {
  const isTextPoll = data.type === "WORDCLOUD" || data.type === "FREETEXT";

  if (isTextPoll) {
    if (data.options.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["options"],
        message: `Options are not allowed for ${data.type} polls`,
      });
    }
  } else {
    if (data.options.length < 2 || data.options.length > 10) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["options"],
        message: "Provide between 2 and 10 options",
      });
    }

    const seen = new Set<string>();
    data.options.forEach((opt, index) => {
      const normalized = opt.label.toLowerCase();
      if (seen.has(normalized)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["options", index, "label"],
          message: "Option labels must be unique (case-insensitive)",
        });
      }
      seen.add(normalized);
    });
  }

  if (data.type !== "MULTIPLE" && data.maxSelections > 1) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["maxSelections"],
      message: "maxSelections > 1 is only valid for MULTIPLE polls",
    });
  }

  if (
    data.type === "MULTIPLE" &&
    data.options.length >= 2 &&
    data.maxSelections > data.options.length
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["maxSelections"],
      message: "maxSelections cannot exceed the number of options",
    });
  }

  const now = Date.now();
  if (data.closesAt) {
    const closesMs = data.closesAt.getTime();
    if (closesMs <= now) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["closesAt"],
        message: "closesAt must be in the future",
      });
    } else if (closesMs > now + NINETY_DAYS_MS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["closesAt"],
        message: "closesAt cannot be more than 90 days in the future",
      });
    }

    if (data.opensAt && closesMs <= data.opensAt.getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["closesAt"],
        message: "closesAt must be after opensAt",
      });
    }
  }
});

export type CreatePollInput = z.infer<typeof CreatePollInputSchema>;

export const UpdatePollInputSchema = z
  .object({
    question: cleanText(3, 300).optional(),
    description: cleanText(1, 1000).nullable().optional(),
    status: PollStatusSchema.optional(),
    resultsVisibility: ResultsVisibilitySchema.optional(),
    requireLogin: z.boolean().optional(),
    allowAnonymousName: z.boolean().optional(),
    opensAt: IsoDateSchema.nullable().optional(),
    closesAt: IsoDateSchema.nullable().optional(),
    maxSelections: z.number().int().min(1).optional(),
    maxEntries: z.number().int().min(1).max(5).optional(),
    allowUpvotes: z.boolean().optional(),
    answersLocked: z.boolean().optional(),
    blockedTerms: z.array(cleanText(1, 60)).max(50).optional(),
    embedEnabled: z.boolean().optional(),
    allowedOrigins: z.array(cleanText(1, 200)).max(20).optional(),
    hideBranding: z.boolean().optional(),
    options: z.array(CreatePollOptionSchema).optional(),
    version: z.number().int().positive().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.options !== undefined) {
      if (data.options.length < 2 || data.options.length > 10) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["options"],
          message: "Provide between 2 and 10 options",
        });
      }

      const seen = new Set<string>();
      data.options.forEach((opt, index) => {
        const normalized = opt.label.toLowerCase();
        if (seen.has(normalized)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["options", index, "label"],
            message: "Option labels must be unique (case-insensitive)",
          });
        }
        seen.add(normalized);
      });

      if (data.maxSelections !== undefined && data.maxSelections > data.options.length) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["maxSelections"],
          message: "maxSelections cannot exceed the number of options",
        });
      }
    }

    if (data.closesAt) {
      const now = Date.now();
      const closesMs = data.closesAt.getTime();
      if (closesMs <= now) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["closesAt"],
          message: "closesAt must be in the future",
        });
      } else if (closesMs > now + NINETY_DAYS_MS) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["closesAt"],
          message: "closesAt cannot be more than 90 days in the future",
        });
      }

      if (data.opensAt && closesMs <= data.opensAt.getTime()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["closesAt"],
          message: "closesAt must be after opensAt",
        });
      }
    }
  });

export type UpdatePollInput = z.infer<typeof UpdatePollInputSchema>;

export const PollOptionPublicSchema = z.object({
  id: PollIdSchema,
  label: z.string(),
  position: z.number().int().nonnegative(),
  color: z.string().nullable(),
});

export type PollOptionPublic = z.infer<typeof PollOptionPublicSchema>;

export const PollViewerSchema = z.object({
  hasVoted: z.boolean(),
  canSeeResults: z.boolean(),
  votedOptionIds: z.array(PollIdSchema),
});

export type PollViewer = z.infer<typeof PollViewerSchema>;

export const PollPublicSchema = z.object({
  id: PollIdSchema,
  code: PollCodeSchema,
  question: z.string(),
  description: z.string().nullable(),
  type: PollTypeSchema,
  maxSelections: z.number().int().min(1).optional(),
  maxEntries: z.number().int().min(1).max(5).optional(),
  allowUpvotes: z.boolean().optional(),
  answersLocked: z.boolean().optional(),
  roundsMode: z.boolean().optional(),
  quizMode: z.boolean().optional(),
  roundDurationSec: z.number().int().min(5).max(300).optional(),
  revealDelaySec: z.number().int().min(0).max(10).optional(),
  embedEnabled: z.boolean().optional(),
  hideBranding: z.boolean().optional(),
  status: PollStatusSchema,
  options: z.array(PollOptionPublicSchema),
  resultsVisibility: ResultsVisibilitySchema,
  requireLogin: z.boolean().optional(),
  closesAt: z.string().datetime({ offset: true }).nullable(),
  totalVotes: z.number().int().nonnegative().nullable(),
  viewer: PollViewerSchema,
});

export type PollPublic = z.infer<typeof PollPublicSchema>;

export const PollAdminSchema = PollPublicSchema.extend({
  ownerId: PollIdSchema.nullable(),
  createdAt: z.string().datetime({ offset: true }),
  reportCount: z.number().int().nonnegative(),
  adminUrl: z.string().url(),
  version: z.number().int().positive().optional(),
  allowAnonymousName: z.boolean().optional(),
  allowedOrigins: z.array(z.string()).optional(),
});

export type PollAdmin = z.infer<typeof PollAdminSchema>;

export const DASHBOARD_STATUS_FILTERS = ["ALL", "LIVE", "SCHEDULED", "CLOSED", "TRASH"] as const;
export const DashboardStatusFilterSchema = z.enum(DASHBOARD_STATUS_FILTERS);
export type DashboardStatusFilter = z.infer<typeof DashboardStatusFilterSchema>;

export const DASHBOARD_SORTS = ["newest", "most_votes", "closing_soon"] as const;
export const DashboardSortSchema = z.enum(DASHBOARD_SORTS);
export type DashboardSort = z.infer<typeof DashboardSortSchema>;

export const AuditLogEntrySchema = z.object({
  id: z.string(),
  pollId: z.string().nullable(),
  actorId: z.string().nullable(),
  action: z.string(),
  meta: z.record(z.string(), z.unknown()),
  createdAt: z.string().datetime({ offset: true }),
});

export type AuditLogEntry = z.infer<typeof AuditLogEntrySchema>;
