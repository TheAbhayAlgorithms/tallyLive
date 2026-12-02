import { z } from "zod";
import { PollIdSchema } from "@/modules/common/schema";

export const StartRoundInputSchema = z.object({
  durationSec: z.number().int().min(5).max(300).optional(),
  revealDelaySec: z.number().int().min(0).max(10).optional(),
  points: z.number().int().min(100).max(5000).default(1000),
});

export type StartRoundInput = z.infer<typeof StartRoundInputSchema>;

export const RoundItemSchema = z.object({
  id: z.string(),
  pollId: PollIdSchema,
  index: z.number().int().nonnegative(),
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
  revealAt: z.string().datetime({ offset: true }).nullable(),
  points: z.number().int().positive(),
  status: z.enum(["PENDING", "ACTIVE", "REVEALED", "CLOSED"]),
  answeredCount: z.number().int().nonnegative().optional(),
  serverNow: z.string().datetime({ offset: true }).optional(),
});

export type RoundItem = z.infer<typeof RoundItemSchema>;

export const LeaderboardEntrySchema = z.object({
  rank: z.number().int().positive(),
  voterId: z.string(),
  displayName: z.string(),
  points: z.number().int().nonnegative(),
  correctCount: z.number().int().nonnegative(),
  streak: z.number().int().nonnegative(),
  isViewer: z.boolean().optional(),
});

export type LeaderboardEntry = z.infer<typeof LeaderboardEntrySchema>;
