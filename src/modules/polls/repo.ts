import { db } from "@/lib/db";
import type { PollStatus } from "./schema";

export interface PollOptionRecord {
  id: string;
  label: string;
  position: number;
  voteCount: number;
}

export interface PollRecord {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  status: PollStatus;
  allowMultiple: boolean;
  expiresAt: Date | null;
  closedAt: Date | null;
  creatorId: string | null;
  createdAt: Date;
  updatedAt: Date;
  options: PollOptionRecord[];
}

export interface PollRepo {
  create(data: {
    slug: string;
    title: string;
    description: string | null;
    allowMultiple: boolean;
    expiresAt: Date | null;
    creatorId: string | null;
    options: string[];
  }): Promise<PollRecord>;
  findByIdOrSlug(idOrSlug: string): Promise<PollRecord | null>;
  listByCreator(params: {
    creatorId: string;
    limit: number;
    cursor?: string;
  }): Promise<{ items: PollRecord[]; nextCursor: string | null; hasMore: boolean }>;
  closePoll(id: string, closedAt: Date): Promise<PollRecord>;
}

const pollInclude = {
  options: {
    orderBy: { position: "asc" as const },
    select: {
      id: true,
      label: true,
      position: true,
      voteCount: true,
    },
  },
};

export const pollRepo: PollRepo = {
  async create(data) {
    return db.poll.create({
      data: {
        slug: data.slug,
        title: data.title,
        description: data.description,
        allowMultiple: data.allowMultiple,
        expiresAt: data.expiresAt,
        creatorId: data.creatorId,
        options: {
          create: data.options.map((label, index) => ({
            label,
            position: index,
          })),
        },
      },
      include: pollInclude,
    });
  },

  async findByIdOrSlug(idOrSlug) {
    return db.poll.findFirst({
      where: {
        OR: [{ id: idOrSlug }, { slug: idOrSlug }],
      },
      include: pollInclude,
    });
  },

  async listByCreator({ creatorId, limit, cursor }) {
    const rows = await db.poll.findMany({
      where: { creatorId },
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      include: pollInclude,
    });

    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const lastItem = items.at(-1);
    const nextCursor = hasMore && lastItem ? lastItem.id : null;

    return { items, nextCursor, hasMore };
  },

  async closePoll(id, closedAt) {
    return db.poll.update({
      where: { id },
      data: {
        status: "CLOSED",
        closedAt,
      },
      include: pollInclude,
    });
  },
};
