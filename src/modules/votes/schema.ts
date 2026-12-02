import { z } from "zod";
import { cleanText, PollIdSchema } from "@/modules/common/schema";
import { PollStatusSchema, PollTypeSchema, PollViewerSchema } from "@/modules/polls/schema";

export const ResultsOptionSchema = z.object({
  id: PollIdSchema,
  label: z.string(),
  count: z.number().int().nonnegative(),
  percent: z.number().min(0).max(100),
});

export type ResultsOption = z.infer<typeof ResultsOptionSchema>;

export const RankedRoundSchema = z.object({
  round: z.number().int().min(1),
  counts: z.record(z.string(), z.number().int().nonnegative()),
  eliminated: PollIdSchema.optional(),
  eliminatedOptionId: PollIdSchema.nullable().optional(),
  winnerOptionId: PollIdSchema.nullable().optional(),
  exhausted: z.number().int().nonnegative().optional(),
});

export type RankedRound = z.infer<typeof RankedRoundSchema>;

export const WordCountSchema = z.object({
  text: z.string(),
  count: z.number().int().nonnegative(),
  weight: z.number().min(0).max(1).optional(),
});

export type WordCount = z.infer<typeof WordCountSchema>;

export const FreeTextAnswerSchema = z.object({
  id: z.string(),
  text: z.string(),
  upvoteCount: z.number().int().nonnegative(),
  createdAt: z.string().datetime({ offset: true }),
  viewerUpvoted: z.boolean().optional(),
});

export type FreeTextAnswer = z.infer<typeof FreeTextAnswerSchema>;

export const ResultsSnapshotSchema = z.object({
  pollId: PollIdSchema,
  pollType: PollTypeSchema.optional(),
  status: PollStatusSchema,
  totalVotes: z.number().int().nonnegative(),
  options: z.array(ResultsOptionSchema),
  rankedRounds: z.array(RankedRoundSchema).optional(),
  winnerOptionId: PollIdSchema.nullable().optional(),
  correctOptionIds: z.array(PollIdSchema).optional(),
  words: z.array(WordCountSchema).optional(),
  answers: z.array(FreeTextAnswerSchema).optional(),
  updatedAt: z.string().datetime({ offset: true }),
  version: z.number().int().nonnegative(),
});

export type ResultsSnapshot = z.infer<typeof ResultsSnapshotSchema>;

const SingleVoteInputSchema = z.object({
  kind: z.literal("single"),
  optionId: PollIdSchema,
});

const MultipleVoteInputSchema = z.object({
  kind: z.literal("multiple"),
  optionIds: z
    .array(PollIdSchema)
    .min(1, "Select at least 1 option")
    .max(10, "Select at most 10 options")
    .refine((ids) => new Set(ids).size === ids.length, "Duplicate optionIds are not allowed"),
});

const RankedVoteInputSchema = z.object({
  kind: z.literal("ranked"),
  ranking: z
    .array(PollIdSchema)
    .min(1, "Rank at least 1 option")
    .max(10, "Rank at most 10 options")
    .refine((ids) => new Set(ids).size === ids.length, "Duplicate options in ranking are not allowed"),
});

const TextVoteInputSchema = z.object({
  kind: z.literal("text"),
  text: cleanText(1, 280).optional(),
  texts: z.array(cleanText(1, 280)).min(1).max(5).optional(),
});

export const CastVoteInputSchema = z
  .discriminatedUnion("kind", [
    SingleVoteInputSchema,
    MultipleVoteInputSchema,
    RankedVoteInputSchema,
    TextVoteInputSchema,
  ])
  .superRefine((data, ctx) => {
    if (data.kind === "text" && !data.text && (!data.texts || data.texts.length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["text"],
        message: "Provide at least 1 text response",
      });
    }
  });

export type CastVoteInput = z.infer<typeof CastVoteInputSchema>;

export const CastVoteResultSchema = z.object({
  voteId: PollIdSchema,
  results: ResultsSnapshotSchema.nullable(),
  viewer: PollViewerSchema,
});

export type CastVoteResult = z.infer<typeof CastVoteResultSchema>;
