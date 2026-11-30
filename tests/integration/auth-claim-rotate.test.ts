import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import * as authMod from "@/lib/auth";
import { DELETE as deleteMe } from "@/app/api/v1/me/route";
import { POST as claimPolls } from "@/app/api/v1/me/claim/route";
import { POST as closePoll } from "@/app/api/v1/polls/[id]/close/route";
import { POST as rotateKey } from "@/app/api/v1/polls/[id]/rotate-key/route";
import { GET as getPoll } from "@/app/api/v1/polls/[id]/route";
import { POST as castVote } from "@/app/api/v1/polls/[id]/votes/route";
import { generatePollCode } from "@/lib/ids/code";
import { hashAdminKey, requireOwnerOrAdminKey } from "@/modules/auth/guards";

describe("Feature 9 — Auth guards, admin key rotation, claim flow, and account deletion", () => {
  const createdPollIds: string[] = [];
  let userAId = "";
  let userBId = "";

  beforeAll(async () => {
    const userA = await db.user.upsert({
      where: { email: "auth-a@pollpulse.dev" },
      update: {},
      create: { email: "auth-a@pollpulse.dev", name: "User A" },
    });
    const userB = await db.user.upsert({
      where: { email: "auth-b@pollpulse.dev" },
      update: {},
      create: { email: "auth-b@pollpulse.dev", name: "User B" },
    });
    userAId = userA.id;
    userBId = userB.id;
  });

  afterAll(async () => {
    if (createdPollIds.length > 0) {
      await db.poll.deleteMany({ where: { id: { in: createdPollIds } } });
    }
    await db.user.deleteMany({
      where: { email: { in: ["auth-a@pollpulse.dev", "auth-b@pollpulse.dev"] } },
    });
  });

  it("enforces owner/adminKey guards and invalidates old key immediately on rotate", async () => {
    const oldKey = "old-admin-key-32chars-minimum-123";
    const poll = await db.poll.create({
      data: {
        code: `RT${Date.now().toString().slice(-5)}`,
        adminKeyHash: hashAdminKey(oldKey),
        question: "Rotate key test?",
        type: "SINGLE",
        status: "OPEN",
        options: {
          create: [
            { label: "Yes", position: 0 },
            { label: "No", position: 1 },
          ],
        },
      },
    });
    createdPollIds.push(poll.id);

    // Other user rejected
    await expect(
      requireOwnerOrAdminKey(poll.code, { kind: "user", userId: userBId }, null),
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });

    // Valid old key rotates to new key
    const rotateRes = await rotateKey(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.code}/rotate-key`, {
        method: "POST",
        headers: { "x-admin-key": oldKey },
      }),
      { params: Promise.resolve({ id: poll.code }) },
    );
    expect(rotateRes.status).toBe(200);
    const rotateJson = (await rotateRes.json()) as { data: { adminKey: string } };
    const newKey = rotateJson.data.adminKey;
    expect(newKey).not.toBe(oldKey);

    // Old key is now rejected
    const oldCloseRes = await closePoll(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.code}/close`, {
        method: "POST",
        headers: { "x-admin-key": oldKey },
      }),
      { params: Promise.resolve({ id: poll.code }) },
    );
    expect(oldCloseRes.status).toBe(403);

    // New key succeeds
    const newCloseRes = await closePoll(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.code}/close`, {
        method: "POST",
        headers: { "x-admin-key": newKey },
      }),
      { params: Promise.resolve({ id: poll.code }) },
    );
    expect(newCloseRes.status).toBe(200);
  });

  it("claims anonymous poll for signed-in user and anonymises on DELETE /api/v1/me", async () => {
    const key = "claim-admin-key-32chars-minimum-1";
    const poll = await db.poll.create({
      data: {
        code: generatePollCode(),
        adminKeyHash: hashAdminKey(key),
        question: "Claim & delete test?",
        type: "SINGLE",
        status: "OPEN",
        options: {
          create: [
            { label: "A", position: 0 },
            { label: "B", position: 1 },
          ],
        },
      },
    });
    createdPollIds.push(poll.id);

    const authSpy = vi.spyOn(authMod, "auth").mockResolvedValue({
      user: { id: userAId, email: "auth-a@pollpulse.dev" },
      expires: new Date(Date.now() + 60_000).toISOString(),
    } as never);

    try {
      const claimBody = JSON.stringify({ claims: [{ code: poll.code, adminKey: key }] });
      const claimRes = await claimPolls(
        new NextRequest("http://localhost:3000/api/v1/me/claim", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Length": String(Buffer.byteLength(claimBody)),
          },
          body: claimBody,
        }),
        { params: Promise.resolve({}) },
      );
      expect(claimRes.status).toBe(200);
      const claimJson = (await claimRes.json()) as { data: { claimedCodes: string[] } };
      expect(claimJson.data.claimedCodes).toContain(poll.code);

      const claimedPoll = await db.poll.findUnique({ where: { id: poll.id } });
      expect(claimedPoll?.ownerId).toBe(userAId);
      expect(claimedPoll?.adminKeyHash).toBeNull();

      // Delete account anonymises owned poll
      const delRes = await deleteMe(
        new NextRequest("http://localhost:3000/api/v1/me", { method: "DELETE" }),
        { params: Promise.resolve({}) },
      );
      expect(delRes.status).toBe(204);

      const afterDelete = await db.poll.findUnique({ where: { id: poll.id } });
      expect(afterDelete?.ownerId).toBeNull();
    } finally {
      authSpy.mockRestore();
    }
  });

  it("allows GET /polls/[id] on requireLogin poll but returns 401 LOGIN_REQUIRED on POST /votes", async () => {
    const poll = await db.poll.create({
      data: {
        code: `LG${Date.now().toString().slice(-5)}`,
        question: "Login required poll?",
        type: "SINGLE",
        status: "OPEN",
        requireLogin: true,
        options: {
          create: [
            { label: "Yes", position: 0 },
            { label: "No", position: 1 },
          ],
        },
      },
      include: { options: true },
    });
    createdPollIds.push(poll.id);

    const getRes = await getPoll(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.code}`),
      { params: Promise.resolve({ id: poll.code }) },
    );
    expect(getRes.status).toBe(200);

    const voteBody = JSON.stringify({ kind: "single", optionId: poll.options[0]?.id });
    const voteRes = await castVote(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.code}/votes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(voteBody)),
        },
        body: voteBody,
      }),
      { params: Promise.resolve({ id: poll.code }) },
    );
    expect(voteRes.status).toBe(401);
    const problem = (await voteRes.json()) as { code: string };
    expect(problem.code).toBe("LOGIN_REQUIRED");
  });
});
