import { db } from "@/lib/db";

export async function findOwnedPollsByIds(ownerId: string, pollIds: string[]) {
  return db.poll.findMany({
    where: {
      id: { in: pollIds },
      ownerId,
      deletedAt: null,
    },
    select: {
      id: true,
      code: true,
      question: true,
      status: true,
      totalVotes: true,
      closesAt: true,
      opensAt: true,
    },
  });
}

export async function insertPollSet(params: {
  ownerId: string;
  title: string;
  pollIds: string[];
}) {
  return db.pollSet.create({
    data: {
      ownerId: params.ownerId,
      title: params.title,
      pollIds: params.pollIds,
    },
  });
}

export async function findPollSetsByOwner(ownerId: string) {
  return db.pollSet.findMany({
    where: { ownerId },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}

export async function findPollSetById(id: string) {
  return db.pollSet.findUnique({
    where: { id },
  });
}

export async function findPollsForSet(pollIds: string[]) {
  return db.poll.findMany({
    where: {
      id: { in: pollIds },
      deletedAt: null,
    },
    select: {
      id: true,
      code: true,
      question: true,
      status: true,
      totalVotes: true,
      closesAt: true,
      opensAt: true,
    },
  });
}
