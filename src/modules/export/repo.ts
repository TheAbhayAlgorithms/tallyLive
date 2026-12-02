import { db } from "@/lib/db";

export interface VoteExportRecord {
  id: string;
  createdAt: Date;
  voterId: string;
  userId: string | null;
  country: string | null;
  user: { name: string | null } | null;
  choices: Array<{
    rank: number | null;
    text: string | null;
    option: { label: string } | null;
  }>;
}

export async function getExportPollWithOptions(idOrCode: string) {
  return db.poll.findFirst({
    where: {
      OR: [{ id: idOrCode }, { code: idOrCode }],
    },
    include: {
      options: { orderBy: { position: "asc" } },
    },
  });
}

export async function pollHasCountryData(pollId: string): Promise<boolean> {
  const found = await db.vote.findFirst({
    where: { pollId, country: { not: null } },
    select: { id: true },
  });
  return Boolean(found);
}

export async function fetchVoteExportBatch(
  pollId: string,
  cursorId: string | null,
  take = 500,
): Promise<VoteExportRecord[]> {
  return db.vote.findMany({
    where: {
      pollId,
      ...(cursorId ? { id: { gt: cursorId } } : {}),
    },
    orderBy: { id: "asc" },
    take,
    select: {
      id: true,
      createdAt: true,
      voterId: true,
      userId: true,
      country: true,
      user: { select: { name: true } },
      choices: {
        orderBy: [{ rank: "asc" }, { id: "asc" }],
        select: {
          rank: true,
          text: true,
          option: { select: { label: true } },
        },
      },
    },
  });
}
