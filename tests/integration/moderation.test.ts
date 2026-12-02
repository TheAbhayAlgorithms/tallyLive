import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as authMod from "@/lib/auth";
import { db } from "@/lib/db";
import { POST as actionReport } from "@/app/api/v1/admin/reports/[reportId]/action/route";
import { GET as listReports } from "@/app/api/v1/admin/reports/route";
import { POST as submitReport } from "@/app/api/v1/polls/[id]/reports/route";
import { GET as getPoll } from "@/app/api/v1/polls/[id]/route";
import { POST as flagSuspicious } from "@/app/api/v1/polls/[id]/suspicious-votes/route";
import { hashAdminKey } from "@/modules/auth/guards";

describe("Feature 18 — Moderation reports, admin queue, & suspicious votes", () => {
  const createdPollIds: string[] = [];
  let adminUserId = "";
  let normalUserId = "";

  beforeAll(async () => {
    const admin = await db.user.upsert({
      where: { email: "mod-admin@pollpulse.dev" },
      update: { role: "ADMIN" },
      create: { email: "mod-admin@pollpulse.dev", name: "Mod Admin", role: "ADMIN" },
    });
    const normal = await db.user.upsert({
      where: { email: "mod-user@pollpulse.dev" },
      update: { isBanned: false },
      create: { email: "mod-user@pollpulse.dev", name: "Normal Creator" },
    });
    adminUserId = admin.id;
    normalUserId = normal.id;
  });

  afterAll(async () => {
    if (createdPollIds.length > 0) {
      await db.poll.deleteMany({ where: { id: { in: createdPollIds } } });
    }
    await db.user.deleteMany({
      where: { email: { in: ["mod-admin@pollpulse.dev", "mod-user@pollpulse.dev"] } },
    });
  });

  function mockSession(userId: string | null) {
    return vi.spyOn(authMod, "auth").mockImplementation(
      (async () =>
        userId
          ? {
              user: { id: userId, email: "mod@pollpulse.dev", name: "Mod" },
              expires: new Date(Date.now() + 60_000).toISOString(),
            }
          : null) as unknown as typeof authMod.auth,
    );
  }

  it("auto-flags poll after 5 distinct reports and enforces admin-only review actions", async () => {
    const poll = await db.poll.create({
      data: {
        code: `MD${Date.now().toString().slice(-5)}`,
        ownerId: normalUserId,
        question: "Reportable Poll?",
        options: { create: [{ label: "Yes", position: 0 }, { label: "No", position: 1 }] },
      },
    });
    createdPollIds.push(poll.id);

    let lastReportId = "";
    // 5 distinct voters report the poll
    for (let i = 0; i < 5; i++) {
      const body = JSON.stringify({ reason: "SPAM", note: `Report #${i + 1}` });
      const res = await submitReport(
        new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}/reports`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Length": String(Buffer.byteLength(body)),
          },
          body,
        }),
        { params: Promise.resolve({ id: poll.id }) },
      );
      expect(res.status).toBe(201);
      const json = (await res.json()) as { data: { id: string } };
      lastReportId = json.data.id;
    }

    const flaggedPoll = await db.poll.findUnique({ where: { id: poll.id } });
    expect(flaggedPoll?.underReview).toBe(true);

    // Non-admin gets 403 on /api/v1/admin/reports
    const userSpy = mockSession(normalUserId);
    const denied = await listReports(
      new NextRequest("http://localhost:3000/api/v1/admin/reports"),
      { params: Promise.resolve({}) },
    );
    userSpy.mockRestore();
    expect(denied.status).toBe(403);

    // Admin lists reports and hides the poll
    const adminSpy = mockSession(adminUserId);
    try {
      const queueRes = await listReports(
        new NextRequest("http://localhost:3000/api/v1/admin/reports?status=OPEN"),
        { params: Promise.resolve({}) },
      );
      expect(queueRes.status).toBe(200);

      const actBody = JSON.stringify({ action: "HIDE_POLL" });
      const actRes = await actionReport(
        new NextRequest(
          `http://localhost:3000/api/v1/admin/reports/${lastReportId}/action`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Content-Length": String(Buffer.byteLength(actBody)),
            },
            body: actBody,
          },
        ),
        { params: Promise.resolve({ reportId: lastReportId }) },
      );
      expect(actRes.status).toBe(200);
    } finally {
      adminSpy.mockRestore();
    }

    // Blocked poll returns 410 on GET /api/v1/polls/[id]
    const blockedGet = await getPoll(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}`),
      { params: Promise.resolve({ id: poll.id }) },
    );
    expect(blockedGet.status).toBe(410);
  });

  it("flags clustered suspicious votes without deleting and recomputes counts", async () => {
    const rawAdminKey = `susp-key-${Date.now()}`;
    const poll = await db.poll.create({
      data: {
        code: `SP${Date.now().toString().slice(-5)}`,
        adminKeyHash: hashAdminKey(rawAdminKey),
        question: "Suspicious Burst Poll?",
        totalVotes: 6,
        options: {
          create: [
            { label: "Legit", position: 0, voteCount: 1 },
            { label: "Bot", position: 1, voteCount: 5 },
          ],
        },
      },
      include: { options: { orderBy: { position: "asc" } } },
    });
    createdPollIds.push(poll.id);

    const legitOpt = poll.options[0]!;
    const botOpt = poll.options[1]!;

    await db.vote.create({
      data: {
        pollId: poll.id,
        voterId: "legit-v",
        ipHash: "unique-ip",
        choices: { create: { optionId: legitOpt.id } },
      },
    });
    for (let i = 0; i < 5; i++) {
      await db.vote.create({
        data: {
          pollId: poll.id,
          voterId: `bot-v-${i}`,
          ipHash: "botnet-ip-hash",
          choices: { create: { optionId: botOpt.id } },
        },
      });
    }

    const res = await flagSuspicious(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}/suspicious-votes`, {
        method: "POST",
        headers: { "X-Admin-Key": rawAdminKey },
      }),
      { params: Promise.resolve({ id: poll.id }) },
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      data: { flaggedCount: number; totalVotes: number };
    };
    expect(json.data).toEqual({ flaggedCount: 5, totalVotes: 1 });
  });
});
