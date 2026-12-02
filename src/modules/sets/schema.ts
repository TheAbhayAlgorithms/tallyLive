import { z } from "zod";
import { cleanText, PollIdSchema } from "@/modules/common/schema";
import { PollStatusSchema } from "@/modules/polls/schema";

export const CreatePollSetInputSchema = z.object({
  title: cleanText(2, 120),
  pollIds: z.array(PollIdSchema).min(1).max(30),
});

export type CreatePollSetInput = z.infer<typeof CreatePollSetInputSchema>;

export const AdvancePollSetInputSchema = z.object({
  currentPollId: PollIdSchema,
  targetPollId: PollIdSchema,
});

export type AdvancePollSetInput = z.infer<typeof AdvancePollSetInputSchema>;

export const PollSetSummaryItemSchema = z.object({
  id: PollIdSchema,
  code: z.string(),
  question: z.string(),
  status: PollStatusSchema,
  totalVotes: z.number().int().nonnegative(),
});

export const PollSetItemSchema = z.object({
  id: z.string(),
  ownerId: z.string(),
  title: z.string(),
  pollIds: z.array(z.string()),
  polls: z.array(PollSetSummaryItemSchema).optional(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});

export type PollSetItem = z.infer<typeof PollSetItemSchema>;
