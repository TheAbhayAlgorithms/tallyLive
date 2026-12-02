import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as authMod from "@/lib/auth";
import { db } from "@/lib/db";
import { getRealtimeAdapter } from "@/lib/realtime";
import { POST as advanceSet } from "@/app/api/v1/sets/[id]/advance/route";
import { GET as getSet } from "@/app/api/v1/sets/[id]/route";
import { GET as listSets, POST as createSet } from "@/app/api/v1/sets/route";

describe("Feature 13 — Poll Sets API integration", () => {
  const createdPollIds: string[] = [];
  const createdSetIds: string[] = [];
  let ownerId = "";
  let otherUserId = "";

  beforeAll(async () => {
    const owner = await db.user.upsert({
      where: { email: "set-owner@pollpulse.dev" },
      update: {},
      create: { email: "set-owner@pollpulse.dev", name: "Set Owner" },
    });
    const other = await db.user.upsert({
      where: { email: "set-other@pollpulse.dev" },
      update: {},
      create: { email: "set-other@pollpulse.dev", name: "Set Other" },
    });
    ownerId = owner.id;
    otherUserId = other.id;
  });

  afterAll(async () => {
    if (createdSetIds.length > 0) {
      await db.pollSet.deleteMany({ where: { id: { in: createdSetIds } } });
    }
    if (createdPollIds.length > 0) {
      await db.poll.deleteMany({ where: { id: { in: createdPollIds } } });
    }
    await db.user.deleteMany({
      where: { email: { in: ["set-owner@pollpulse.dev", "set-other@pollpulse.dev"] } },
    });
  });

  function mockSession(userId: string | null) {
    return vi.spyOn(authMod, "auth").mockImplementation(
      (async () =>
        userId
          ? {
              user: { id: userId, email: "set-owner@pollpulse.dev", name: "Set Owner" },
              expires: new Date(Date.now() + 60_000).toISOString(),
            }
          : null) as unknown as typeof authMod.auth,
    );
  }

  it("creates, lists, fetches, and advances a poll set while emitting set SSE events", async () => {
    const p1 = await db.poll.create({
      data: {
        code: `S1${Date.now().toString().slice(-5)}`,
        ownerId,
        question: "Deck Question 1?",
        options: { create: [{ label: "Yes", position: 0 }, { label: "No", position: 1 }] },
      },
    });
    const p2 = await db.poll.create({
      data: {
        code: `S2${Date.now().toString().slice(-5)}`,
        ownerId,
        question: "Deck Question 2?",
        options: { create: [{ label: "A", position: 0 }, { label: "B", position: 1 }] },
      },
    });
    createdPollIds.push(p1.id, p2.id);

    // Unauthenticated POST -> 401
    const anonSpy = mockSession(null);
    const body = JSON.stringify({ title: "Keynote Session", pollIds: [p1.id, p2.id] });
    const unauthRes = await createSet(
      new NextRequest("http://localhost:3000/api/v1/sets", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(body)),
        },
        body,
      }),
      { params: Promise.resolve({}) },
    );
    anonSpy.mockRestore();
    expect(unauthRes.status).toBe(401);

    // Signed-in owner creates set
    const ownerSpy = mockSession(ownerId);
    let setId = "";
    try {
      const createRes = await createSet(
        new NextRequest("http://localhost:3000/api/v1/sets", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Length": String(Buffer.byteLength(body)),
          },
          body,
        }),
        { params: Promise.resolve({}) },
      );
      expect(createRes.status).toBe(201);
      const createJson = (await createRes.json()) as {
        data: { id: string; pollIds: string[]; polls: Array<{ code: string }> };
      };
      setId = createJson.data.id;
      createdSetIds.push(setId);
      expect(createJson.data.pollIds).toEqual([p1.id, p2.id]);
      expect(createJson.data.polls.map((p) => p.code)).toEqual([p1.code, p2.code]);

      const listRes = await listSets(
        new NextRequest("http://localhost:3000/api/v1/sets"),
        { params: Promise.resolve({}) },
      );
      expect(listRes.status).toBe(200);
      const listJson = (await listRes.json()) as { data: Array<{ id: string }> };
      expect(listJson.data.some((s) => s.id === setId)).toBe(true);
    } finally {
      ownerSpy.mockRestore();
    }

    // Public GET /api/v1/sets/[id] for audience screen
    const getRes = await getSet(
      new NextRequest(`http://localhost:3000/api/v1/sets/${setId}`),
      { params: Promise.resolve({ id: setId }) },
    );
    expect(getRes.status).toBe(200);

    // Other user cannot advance set -> 403
    const otherSpy = mockSession(otherUserId);
    const advBody = JSON.stringify({ currentPollId: p1.id, targetPollId: p2.id });
    try {
      const forbiddenAdv = await advanceSet(
        new NextRequest(`http://localhost:3000/api/v1/sets/${setId}/advance`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Length": String(Buffer.byteLength(advBody)),
          },
          body: advBody,
        }),
        { params: Promise.resolve({ id: setId }) },
      );
      expect(forbiddenAdv.status).toBe(403);
    } finally {
      otherSpy.mockRestore();
    }

    // Owner advances set and realtime adapter publishes set event
    const publishSpy = vi.spyOn(getRealtimeAdapter(), "publish");
    const ownerAdvSpy = mockSession(ownerId);
    try {
      const advRes = await advanceSet(
        new NextRequest(`http://localhost:3000/api/v1/sets/${setId}/advance`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Length": String(Buffer.byteLength(advBody)),
          },
          body: advBody,
        }),
        { params: Promise.resolve({ id: setId }) },
      );
      expect(advRes.status).toBe(200);
      const advJson = (await advRes.json()) as {
        data: { setId: string; pollId: string; pollCode: string; index: number };
      };
      expect(advJson.data).toEqual({
        setId,
        pollId: p2.id,
        pollCode: p2.code,
        index: 1,
      });
      expect(publishSpy).toHaveBeenCalledWith(
        `results:${p1.id}`,
        expect.objectContaining({
          type: "set",
          payload: expect.objectContaining({
            setId,
            pollId: p2.id,
            pollCode: p2.code,
            index: 1,
          }),
        }),
      );
    } finally {
      publishSpy.mockRestore();
      ownerAdvSpy.mockRestore();
    }
  });
});
