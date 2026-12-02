import { forbidden, notFound, validation } from "@/lib/errors";
import type { Viewer } from "@/lib/http";
import { getRealtimeAdapter } from "@/lib/realtime";
import { requireUser } from "@/modules/auth/guards";
import { computeEffectiveStatus } from "@/modules/polls/visibility";
import {
  findOwnedPollsByIds,
  findPollSetById,
  findPollSetsByOwner,
  findPollsForSet,
  insertPollSet,
} from "./repo";
import {
  AdvancePollSetInputSchema,
  CreatePollSetInputSchema,
  type PollSetItem,
} from "./schema";

export async function createPollSet(
  rawInput: unknown,
  viewer: Viewer,
): Promise<PollSetItem> {
  const { userId } = requireUser(viewer);
  const input = CreatePollSetInputSchema.parse(rawInput);

  // Preserve unique order while deduplicating repeated ids
  const orderedIds: string[] = [];
  const seen = new Set<string>();
  for (const pid of input.pollIds) {
    if (!seen.has(pid)) {
      seen.add(pid);
      orderedIds.push(pid);
    }
  }

  const ownedPolls = await findOwnedPollsByIds(userId, orderedIds);
  const ownedById = new Map(ownedPolls.map((p) => [p.id, p]));
  const missing = orderedIds.filter((id) => !ownedById.has(id));
  if (missing.length > 0) {
    throw validation("All polls in a set must exist and belong to you", [
      {
        path: "pollIds",
        message: `Polls not found or not owned by you: ${missing.join(", ")}`,
        code: "POLL_NOT_FOUND",
      },
    ]);
  }

  const created = await insertPollSet({
    ownerId: userId,
    title: input.title,
    pollIds: orderedIds,
  });

  const now = new Date();
  return {
    id: created.id,
    ownerId: created.ownerId,
    title: created.title,
    pollIds: created.pollIds,
    polls: orderedIds.flatMap((id) => {
      const p = ownedById.get(id);
      if (!p) return [];
      return [
        {
          id: p.id,
          code: p.code,
          question: p.question,
          status: computeEffectiveStatus(p, now),
          totalVotes: p.totalVotes,
        },
      ];
    }),
    createdAt: created.createdAt.toISOString(),
    updatedAt: created.updatedAt.toISOString(),
  };
}

export async function listMyPollSets(viewer: Viewer): Promise<PollSetItem[]> {
  const { userId } = requireUser(viewer);
  const sets = await findPollSetsByOwner(userId);
  return sets.map((s) => ({
    id: s.id,
    ownerId: s.ownerId,
    title: s.title,
    pollIds: s.pollIds,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  }));
}

export async function getPollSet(setId: string): Promise<PollSetItem> {
  const set = await findPollSetById(setId);
  if (!set) {
    throw notFound("Poll set not found", "POLL_NOT_FOUND");
  }

  const polls = await findPollsForSet(set.pollIds);
  const byId = new Map(polls.map((p) => [p.id, p]));
  const now = new Date();

  return {
    id: set.id,
    ownerId: set.ownerId,
    title: set.title,
    pollIds: set.pollIds,
    polls: set.pollIds.flatMap((id) => {
      const p = byId.get(id);
      if (!p) return [];
      return [
        {
          id: p.id,
          code: p.code,
          question: p.question,
          status: computeEffectiveStatus(p, now),
          totalVotes: p.totalVotes,
        },
      ];
    }),
    createdAt: set.createdAt.toISOString(),
    updatedAt: set.updatedAt.toISOString(),
  };
}

export async function advancePollSet(
  setId: string,
  rawInput: unknown,
  viewer: Viewer,
): Promise<{
  setId: string;
  pollId: string;
  pollCode: string;
  index: number;
}> {
  const { userId } = requireUser(viewer);
  const input = AdvancePollSetInputSchema.parse(rawInput);

  const set = await findPollSetById(setId);
  if (!set) {
    throw notFound("Poll set not found", "POLL_NOT_FOUND");
  }
  if (set.ownerId !== userId) {
    throw forbidden("You do not have permission to control this poll set");
  }

  const index = set.pollIds.indexOf(input.targetPollId);
  if (index === -1) {
    throw validation("Target poll is not part of this poll set", [
      {
        path: "targetPollId",
        message: "Target poll is not part of this poll set",
        code: "OPTION_INVALID",
      },
    ]);
  }

  const polls = await findPollsForSet([input.targetPollId]);
  const target = polls[0];
  if (!target) {
    throw notFound("Target poll not found", "POLL_NOT_FOUND");
  }

  const payload = {
    setId: set.id,
    pollId: target.id,
    pollCode: target.code,
    index,
  };

  try {
    const adapter = getRealtimeAdapter();
    await adapter.publish(`results:${input.currentPollId}`, {
      id: `${Date.now()}`,
      type: "set",
      ts: new Date().toISOString(),
      payload,
    });
  } catch {
    // Best-effort live advance broadcast; presenter still receives target info
  }

  return payload;
}
