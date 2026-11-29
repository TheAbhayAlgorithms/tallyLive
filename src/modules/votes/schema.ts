import { z } from "zod";
import { pollResultsDtoSchema } from "@/modules/polls/schema";

export const castVoteSchema = z.object({
  optionIds: z
    .array(z.string().min(1, "Option ID is required"))
    .min(1, "Select at least one option")
    .max(10, "Too many options selected")
    .refine((ids) => new Set(ids).size === ids.length, "Duplicate option IDs are not allowed"),
});

export type CastVoteInput = z.infer<typeof castVoteSchema>;

export const voteReceiptSchema = z.object({
  pollId: z.string(),
  votedOptionIds: z.array(z.string()),
  results: pollResultsDtoSchema,
});

export type VoteReceiptDto = z.infer<typeof voteReceiptSchema>;
