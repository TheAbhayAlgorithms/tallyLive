import { z } from "zod";
import { PollIdSchema } from "@/modules/common/schema";
import { PollStatusSchema } from "@/modules/polls/schema";
import { ResultsSnapshotSchema } from "@/modules/votes/schema";

const BaseSseEventSchema = z.object({
  id: z.string().min(1),
  ts: z.string().datetime({ offset: true }),
});

export const ResultsEventSchema = BaseSseEventSchema.extend({
  type: z.literal("results"),
  payload: ResultsSnapshotSchema,
});

export type ResultsEvent = z.infer<typeof ResultsEventSchema>;

export const StatusEventSchema = BaseSseEventSchema.extend({
  type: z.literal("status"),
  payload: z.object({
    pollId: PollIdSchema,
    status: PollStatusSchema,
    closedAt: z.string().datetime({ offset: true }).nullable(),
  }),
});

export type StatusEvent = z.infer<typeof StatusEventSchema>;

export const PresenceEventSchema = BaseSseEventSchema.extend({
  type: z.literal("presence"),
  payload: z.object({
    pollId: PollIdSchema,
    activeViewers: z.number().int().nonnegative(),
  }),
});

export type PresenceEvent = z.infer<typeof PresenceEventSchema>;

export const RoundEventSchema = BaseSseEventSchema.extend({
  type: z.literal("round"),
  payload: z.object({
    pollId: PollIdSchema,
    roundId: z.string().optional(),
    roundIndex: z.number().int().nonnegative(),
    status: z.enum(["PENDING", "ACTIVE", "REVEALED", "CLOSED"]),
    startsAt: z.string().datetime({ offset: true }).optional(),
    endsAt: z.string().datetime({ offset: true }).optional(),
    serverNow: z.string().datetime({ offset: true }).optional(),
    answeredCount: z.number().int().nonnegative().optional(),
  }),
});

export type RoundEvent = z.infer<typeof RoundEventSchema>;

export const SetEventSchema = BaseSseEventSchema.extend({
  type: z.literal("set"),
  payload: z.object({
    setId: z.string().min(1),
    pollId: PollIdSchema,
    pollCode: z.string().min(1),
    index: z.number().int().nonnegative(),
  }),
});

export type SetEvent = z.infer<typeof SetEventSchema>;

export const ModerationEventSchema = BaseSseEventSchema.extend({
  type: z.literal("moderation"),
  payload: z.object({
    pollId: PollIdSchema,
    action: z.enum([
      "hide_answer",
      "unhide_answer",
      "lock_answers",
      "unlock_answers",
    ]),
    answerId: z.string().optional(),
    answersLocked: z.boolean().optional(),
  }),
});

export type ModerationEvent = z.infer<typeof ModerationEventSchema>;

export const SseEventSchema = z.discriminatedUnion("type", [
  ResultsEventSchema,
  StatusEventSchema,
  PresenceEventSchema,
  RoundEventSchema,
  SetEventSchema,
  ModerationEventSchema,
]);

export type SseEvent = z.infer<typeof SseEventSchema>;
