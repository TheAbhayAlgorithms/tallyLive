import { z } from "zod";
import { cleanText } from "@/modules/common/schema";
import { CreatePollInputSchema, PollTypeSchema, ResultsVisibilitySchema } from "@/modules/polls/schema";

export const TEMPLATE_CATEGORIES = [
  "Meetings",
  "Team",
  "Education",
  "Events",
  "Product",
  "Fun",
] as const;

export const TemplateCategorySchema = z.enum(TEMPLATE_CATEGORIES);
export type TemplateCategory = z.infer<typeof TemplateCategorySchema>;

export const TemplatePayloadSchema = z
  .object({
    question: cleanText(3, 300),
    description: cleanText(1, 1000).optional(),
    type: PollTypeSchema.default("SINGLE"),
    options: z.array(cleanText(1, 120)).default([]),
    maxSelections: z.number().int().min(1).max(10).default(1),
    resultsVisibility: ResultsVisibilitySchema.optional(),
  })
  .superRefine((data, ctx) => {
    // Validate with the exact same CreatePollInputSchema used on POST /api/v1/polls
    const candidate = {
      question: data.question,
      ...(data.description ? { description: data.description } : {}),
      type: data.type,
      options: data.options.map((label) => ({ label })),
      maxSelections: data.maxSelections,
      resultsVisibility: data.resultsVisibility ?? "ALWAYS",
    };

    const checked = CreatePollInputSchema.safeParse(candidate);
    if (!checked.success) {
      for (const issue of checked.error.issues) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: issue.path,
          message: issue.message,
        });
      }
    }
  });

export type TemplatePayload = z.infer<typeof TemplatePayloadSchema>;

export const CreateTemplateInputSchema = z
  .object({
    title: cleanText(2, 120),
    category: TemplateCategorySchema.default("Team"),
    isPublic: z.boolean().default(false),
    pollId: cleanText(1, 64).optional(),
    payload: TemplatePayloadSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.pollId && !data.payload) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["payload"],
        message: "Provide either pollId or template payload",
      });
    }
  });

export type CreateTemplateInput = z.infer<typeof CreateTemplateInputSchema>;

export const TemplateItemSchema = z.object({
  id: z.string(),
  slug: z.string(),
  ownerId: z.string().nullable(),
  title: z.string(),
  category: z.string(),
  isPublic: z.boolean(),
  payload: z.object({
    question: z.string().optional(),
    description: z.string().optional(),
    type: PollTypeSchema.optional(),
    options: z.array(z.string()).optional(),
    maxSelections: z.number().int().min(1).optional(),
  }),
  createdAt: z.string().datetime({ offset: true }),
});

export type TemplateItem = z.infer<typeof TemplateItemSchema>;
