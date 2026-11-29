import crypto from "crypto";
import { features } from "@/config/features";
import { ForbiddenError, NotFoundError, UnauthorizedError } from "@/lib/errors";
import { getRealtimeAdapter, type RealtimeAdapter } from "@/lib/realtime";
import { pollRepo, type PollRecord, type PollRepo } from "./repo";
import {
  createPollSchema,
  pollListQuerySchema,
  updatePollSchema,
  type CreatePollInput,
  type PaginatedPollsMeta,
  type PollDto,
  type PollResultsDto,
  type PollStatus,
} from "./schema";

export function computeEffectiveStatus(record: PollRecord, now: Date = new Date()): PollStatus {
  if (record.status === "CLOSED") return "CLOSED";
  if (record.expiresAt && record.expiresAt.getTime() <= now.getTime()) return "CLOSED";
  return "OPEN";
}

export function mapPollToDto(record: PollRecord, now: Date = new Date()): PollDto {
  const totalVotes = record.options.reduce((sum, opt) => sum + opt.voteCount, 0);
  const status = computeEffectiveStatus(record, now);

  return {
    id: record.id,
    slug: record.slug,
    title: record.title,
    description: record.description,
    status,
    allowMultiple: record.allowMultiple,
    totalVotes,
    expiresAt: record.expiresAt ? record.expiresAt.toISOString() : null,
    closedAt: record.closedAt ? record.closedAt.toISOString() : null,
    createdAt: record.createdAt.toISOString(),
    creatorId: record.creatorId,
    options: record.options.map((opt) => ({
      id: opt.id,
      label: opt.label,
      position: opt.position,
      voteCount: opt.voteCount,
      percentage: totalVotes > 0 ? Math.round((opt.voteCount / totalVotes) * 1000) / 10 : 0,
    })),
  };
}

export function mapPollToResultsDto(record: PollRecord, now: Date = new Date()): PollResultsDto {
  const dto = mapPollToDto(record, now);
  return {
    pollId: dto.id,
    slug: dto.slug,
    status: dto.status,
    totalVotes: dto.totalVotes,
    updatedAt: record.updatedAt.toISOString(),
    options: dto.options,
  };
}

function generateSlug(): string {
  return crypto.randomBytes(5).toString("base64url").slice(0, 8);
}

export function createPollService(
  repo: PollRepo = pollRepo,
  realtime: RealtimeAdapter = getRealtimeAdapter(),
) {
  return {
    async createPoll(rawInput: unknown, creatorId: string | null): Promise<PollDto> {
      if (!features.anonymousPollCreation && !creatorId) {
        throw new UnauthorizedError("You must be signed in to create a poll");
      }

      const input: CreatePollInput = createPollSchema.parse(rawInput);
      const now = new Date();
      const expiresAt = input.expiresInMinutes
        ? new Date(now.getTime() + input.expiresInMinutes * 60_000)
        : null;

      const created = await repo.create({
        slug: generateSlug(),
        title: input.title,
        description: input.description ?? null,
        allowMultiple: input.allowMultiple,
        expiresAt,
        creatorId,
        options: input.options,
      });

      return mapPollToDto(created, now);
    },

    async getPoll(idOrSlug: string): Promise<PollDto> {
      const poll = await repo.findByIdOrSlug(idOrSlug);
      if (!poll) {
        throw new NotFoundError("Poll not found");
      }
      return mapPollToDto(poll);
    },

    async getPollResults(idOrSlug: string): Promise<PollResultsDto> {
      const poll = await repo.findByIdOrSlug(idOrSlug);
      if (!poll) {
        throw new NotFoundError("Poll not found");
      }
      return mapPollToResultsDto(poll);
    },

    async listCreatorPolls(
      creatorId: string | null,
      rawQuery: unknown,
    ): Promise<{ items: PollDto[]; meta: PaginatedPollsMeta }> {
      if (!creatorId) {
        throw new UnauthorizedError("Sign in to view your polls");
      }
      const query = pollListQuerySchema.parse(rawQuery);
      const result = await repo.listByCreator({
        creatorId,
        limit: query.limit,
        cursor: query.cursor,
      });

      const now = new Date();
      return {
        items: result.items.map((item) => mapPollToDto(item, now)),
        meta: {
          limit: query.limit,
          nextCursor: result.nextCursor,
          hasMore: result.hasMore,
        },
      };
    },

    async closePoll(idOrSlug: string, actorUserId: string | null): Promise<PollDto> {
      if (!actorUserId) {
        throw new UnauthorizedError("Sign in to close a poll");
      }

      updatePollSchema.parse({ status: "CLOSED" });

      const existing = await repo.findByIdOrSlug(idOrSlug);
      if (!existing) {
        throw new NotFoundError("Poll not found");
      }

      if (existing.creatorId !== actorUserId) {
        throw new ForbiddenError("Only the poll creator can close this poll");
      }

      const now = new Date();
      const updated = existing.status === "CLOSED" ? existing : await repo.closePoll(existing.id, now);
      const results = mapPollToResultsDto(updated, now);

      await realtime.publish(`poll:${updated.id}`, {
        type: "poll.closed",
        payload: results,
      });

      return mapPollToDto(updated, now);
    },
  };
}

export const pollService = createPollService();
