// @vitest-environment node
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as authMod from "@/lib/auth";
import { db } from "@/lib/db";
import { hashAdminKey } from "@/modules/auth/guards";
import { GET as listPolls } from "@/app/api/v1/polls/route";
import {
  DELETE as deletePoll,
  GET as getPoll,
  PATCH as updatePoll,
} from "@/app/api/v1/polls/[id]/route";
import { POST as duplicatePoll } from "@/app/api/v1/polls/[id]/duplicate/route";
import { POST as restorePoll } from "@/app/api/v1/polls/[id]/restore/route";
import { GET as getAuditLogs } from "@/app/api/v1/polls/[id]/audit/route";
import { GET as getMeStream } from "@/app/api/v1/me/stream/route";

describe("Feature 20 — Creator dashboard and poll admin API", () => {
  const createdPollIds: string[] = [];
  let ownerId = "";
  let otherUserId = "";

  beforeAll(async () => {
    const owner = await db.user.upsert({
      where: { email: "dash-owner@pollpulse.dev" },
      update: {},
      create: { email: "dash-owner@pollpulse.dev", name: "Dashboard Owner" },
    });
    const other = await db.user.upsert({
      where: { email: "dash-other@pollpulse.dev" },
      update: {},
      create: { email: "dash-other@pollpulse.dev", name: "Other User" },
    });
    ownerId = owner.id;
    otherUserId = other.id;
  });

  afterAll(async () => {
    if (createdPollIds.length > 0) {
      await db.poll.deleteMany({ where: { id: { in: createdPollIds } } });
    }
    await db.user.deleteMany({
      where: {
        email: { in: ["dash-owner@pollpulse.dev", "dash-other@pollpulse.dev"] },
      },
    });
  });

  function mockSession(userId: string | null) {
    return vi.spyOn(authMod, "auth").mockImplementation(
      (async () =>
        userId
          ? {
              user: { id: userId, email: "dash-owner@pollpulse.dev", name: "Owner" },
              expires: new Date(Date.now() + 60_000).toISOString(),
            }
          : null) as unknown as typeof authMod.auth,
    );
  }

  it("lists polls with filters, search, sort, summary, and signed cursor pagination", async () => {
    const t0 = Date.now() - 60_000;
    const p1 = await db.poll.create({
      data: {
        code: `D1${Date.now().toString().slice(-5)}`,
        ownerId,
        question: "Dashboard Alpha launch date?",
        type: "SINGLE",
        status: "OPEN",
        totalVotes: 4,
        createdAt: new Date(t0),
        options: { create: [{ label: "Mon", position: 0 }, { label: "Tue", position: 1 }] },
      },
    });
    const p2 = await db.poll.create({
      data: {
        code: `D2${Date.now().toString().slice(-5)}`,
        ownerId,
        question: "Dashboard Beta lunch?",
        type: "SINGLE",
        status: "CLOSED",
        closedAt: new Date(),
        totalVotes: 15,
        createdAt: new Date(t0 + 10_000),
        options: { create: [{ label: "Tacos", position: 0 }, { label: "Sushi", position: 1 }] },
      },
    });
    const p3 = await db.poll.create({
      data: {
        code: `D3${Date.now().toString().slice(-5)}`,
        ownerId,
        question: "Dashboard Gamma retro?",
        type: "SINGLE",
        status: "OPEN",
        totalVotes: 9,
        createdAt: new Date(t0 + 20_000),
        options: { create: [{ label: "Good", position: 0 }, { label: "Great", position: 1 }] },
      },
    });
    createdPollIds.push(p1.id, p2.id, p3.id);

    const authSpy = mockSession(ownerId);
    try {
      // Page 1 (limit 2, newest)
      const page1Res = await listPolls(
        new NextRequest("http://localhost:3000/api/v1/polls?limit=2&sort=newest"),
        { params: Promise.resolve({}) },
      );
      expect(page1Res.status).toBe(200);
      const page1Json = (await page1Res.json()) as {
        data: Array<{ id: string }>;
        meta: {
          nextCursor: string | null;
          limit: number;
          summary: { totalPolls: number; livePollsNow: number };
        };
      };
      expect(page1Json.data).toHaveLength(2);
      expect(page1Json.data[0]?.id).toBe(p3.id);
      expect(page1Json.meta.nextCursor).toBeTruthy();
      expect(page1Json.meta.summary.totalPolls).toBeGreaterThanOrEqual(3);
      expect(page1Json.meta.summary.livePollsNow).toBeGreaterThanOrEqual(2);

      // Page 2 using signed cursor
      const page2Res = await listPolls(
        new NextRequest(
          `http://localhost:3000/api/v1/polls?limit=2&sort=newest&cursor=${encodeURIComponent(
            page1Json.meta.nextCursor ?? "",
          )}`,
        ),
        { params: Promise.resolve({}) },
      );
      expect(page2Res.status).toBe(200);
      const page2Json = (await page2Res.json()) as { data: Array<{ id: string }> };
      expect(page2Json.data.some((p) => p.id === p1.id)).toBe(true);

      // Filter LIVE + search q
      const liveSearchRes = await listPolls(
        new NextRequest("http://localhost:3000/api/v1/polls?status=LIVE&q=Alpha"),
        { params: Promise.resolve({}) },
      );
      expect(liveSearchRes.status).toBe(200);
      const liveSearchJson = (await liveSearchRes.json()) as { data: Array<{ id: string }> };
      expect(liveSearchJson.data.map((p) => p.id)).toEqual([p1.id]);

      // Sort by most_votes
      const sortVotesRes = await listPolls(
        new NextRequest("http://localhost:3000/api/v1/polls?sort=most_votes"),
        { params: Promise.resolve({}) },
      );
      const sortVotesJson = (await sortVotesRes.json()) as { data: Array<{ id: string }> };
      expect(sortVotesJson.data[0]?.id).toBe(p2.id);

      // Tampered cursor returns 400
      const badCursorRes = await listPolls(
        new NextRequest("http://localhost:3000/api/v1/polls?cursor=tampered.cursor"),
        { params: Promise.resolve({}) },
      );
      expect(badCursorRes.status).toBe(400);
    } finally {
      authSpy.mockRestore();
    }
  });

  it("supports PATCH optimistic locking, option edits at 0 votes, duplicate, soft delete, restore, and audit log", async () => {
    const adminKey = "admin-key-feature20-test-secret-key-32";
    const poll = await db.poll.create({
      data: {
        code: `E1${Date.now().toString().slice(-5)}`,
        adminKeyHash: hashAdminKey(adminKey),
        question: "Original Question?",
        type: "SINGLE",
        status: "OPEN",
        options: {
          create: [
            { label: "Option One", position: 0 },
            { label: "Option Two", position: 1 },
          ],
        },
      },
    });
    createdPollIds.push(poll.id);

    // 1. Update question & options while totalVotes === 0 with matching version 1
    const patchBody = JSON.stringify({
      question: "Updated Question?",
      options: [{ label: "Red" }, { label: "Blue" }, { label: "Green" }],
      version: 1,
    });
    const patchRes = await updatePoll(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(patchBody)),
          "X-Admin-Key": adminKey,
        },
        body: patchBody,
      }),
      { params: Promise.resolve({ id: poll.id }) },
    );
    expect(patchRes.status).toBe(200);
    const patchJson = (await patchRes.json()) as {
      data: { question: string; version: number; options: Array<{ label: string }> };
    };
    expect(patchJson.data.question).toBe("Updated Question?");
    expect(patchJson.data.version).toBe(2);
    expect(patchJson.data.options.map((o) => o.label)).toEqual(["Red", "Blue", "Green"]);

    // 2. Stale version triggers 409 VERSION_CONFLICT
    const staleBody = JSON.stringify({ question: "Stale write", version: 1 });
    const staleRes = await updatePoll(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(staleBody)),
          "X-Admin-Key": adminKey,
        },
        body: staleBody,
      }),
      { params: Promise.resolve({ id: poll.id }) },
    );
    expect(staleRes.status).toBe(409);

    // 3. Duplicate creates fresh poll with 0 votes and options copied
    const dupRes = await duplicatePoll(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}/duplicate`, {
        method: "POST",
        headers: { "X-Admin-Key": adminKey },
      }),
      { params: Promise.resolve({ id: poll.id }) },
    );
    expect(dupRes.status).toBe(201);
    const dupJson = (await dupRes.json()) as {
      data: { id: string; code: string; question: string; options: Array<{ label: string }> };
    };
    createdPollIds.push(dupJson.data.id);
    expect(dupJson.data.id).not.toBe(poll.id);
    expect(dupJson.data.question).toBe("Updated Question?");
    expect(dupJson.data.options).toHaveLength(3);

    // 4. Soft delete returns 204 and GET /polls/[id] returns 410 until restored
    const delRes = await deletePoll(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}`, {
        method: "DELETE",
        headers: { "X-Admin-Key": adminKey },
      }),
      { params: Promise.resolve({ id: poll.id }) },
    );
    expect(delRes.status).toBe(204);

    const getDeletedRes = await getPoll(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}`),
      { params: Promise.resolve({ id: poll.id }) },
    );
    expect(getDeletedRes.status).toBe(410);

    // 5. Restore recovers the poll cleanly
    const restoreRes = await restorePoll(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}/restore`, {
        method: "POST",
        headers: { "X-Admin-Key": adminKey },
      }),
      { params: Promise.resolve({ id: poll.id }) },
    );
    expect(restoreRes.status).toBe(200);

    // 6. Audit log returns lifecycle actions & blocks another signed-in user
    const auditRes = await getAuditLogs(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}/audit`, {
        headers: { "X-Admin-Key": adminKey },
      }),
      { params: Promise.resolve({ id: poll.id }) },
    );
    expect(auditRes.status).toBe(200);
    const auditJson = (await auditRes.json()) as { data: Array<{ action: string }> };
    expect(auditJson.data.map((a) => a.action)).toEqual(
      expect.arrayContaining(["POLL_RESTORED", "POLL_DELETED", "POLL_UPDATED"]),
    );

    const authOtherSpy = mockSession(otherUserId);
    try {
      const deniedAuditRes = await getAuditLogs(
        new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}/audit`),
        { params: Promise.resolve({ id: poll.id }) },
      );
      expect(deniedAuditRes.status).toBe(403);
    } finally {
      authOtherSpy.mockRestore();
    }
  });

  it("requires authentication on /api/v1/me/stream and streams connected SSE event for logged-in owner", async () => {
    const anonStreamRes = await getMeStream(
      new NextRequest("http://localhost:3000/api/v1/me/stream"),
      { params: Promise.resolve({}) },
    );
    expect(anonStreamRes.status).toBe(401);

    const authSpy = mockSession(ownerId);
    const controller = new AbortController();
    try {
      const streamRes = await getMeStream(
        new NextRequest("http://localhost:3000/api/v1/me/stream", {
          signal: controller.signal,
        }),
        { params: Promise.resolve({}) },
      );
      expect(streamRes.status).toBe(200);
      expect(streamRes.headers.get("Content-Type")).toContain("text/event-stream");
      const reader = streamRes.body?.getReader();
      expect(reader).toBeDefined();
      const decoder = new TextDecoder();
      let combined = "";
      for (let i = 0; i < 4; i++) {
        const chunk = await reader?.read();
        if (!chunk || chunk.done) break;
        combined += decoder.decode(chunk.value, { stream: true });
        if (combined.includes("event: connected")) break;
      }
      expect(combined).toContain("event: connected");
    } finally {
      controller.abort();
      authSpy.mockRestore();
    }
  });
});
