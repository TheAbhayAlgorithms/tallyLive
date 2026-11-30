import crypto from "crypto";
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it, vi } from "vitest";
import { env } from "@/config/env";
import { db } from "@/lib/db";
import * as realtimeMod from "@/lib/realtime";
import { POST as sweepRoute } from "@/app/api/internal/sweep/route";
import { POST as closeRoute } from "@/app/api/v1/polls/[id]/close/route";
import { POST as reopenRoute } from "@/app/api/v1/polls/[id]/reopen/route";
import { PATCH as patchRoute } from "@/app/api/v1/polls/[id]/route";
import { sweepExpiredPolls } from "@/modules/polls/service";
import { voteService } from "@/modules/votes/service";

describe("Feature 5 — Lifecycle endpoints, late-vote grace, and sweeper", () => {
  const createdPollIds: string[] = [];

  afterAll(async () => {
    if (createdPollIds.length > 0) {
      await db.poll.deleteMany({ where: { id: { in: createdPollIds } } });
    }
  });

  it("closes idempotently, extends closesAt via PATCH, and reopens", async () => {
    const adminKey = "test-admin-key-32chars-minimum-len";
    const adminKeyHash = crypto.createHash("sha256").update(adminKey).digest("hex");

    const poll = await db.poll.create({
      data: {
        code: `LF${Date.now().toString().slice(-5)}`,
        adminKeyHash,
        question: "Lifecycle test poll?",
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

    // Close once
    const closeRes1 = await closeRoute(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.code}/close`, {
        method: "POST",
        headers: { "x-admin-key": adminKey },
      }),
      { params: Promise.resolve({ id: poll.code }) },
    );
    expect(closeRes1.status).toBe(200);
    const closeJson1 = (await closeRes1.json()) as { data: { status: string } };
    expect(closeJson1.data.status).toBe("CLOSED");

    // Close again (idempotent)
    const closeRes2 = await closeRoute(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.code}/close`, {
        method: "POST",
        headers: { "x-admin-key": adminKey },
      }),
      { params: Promise.resolve({ id: poll.code }) },
    );
    expect(closeRes2.status).toBe(200);

    // Reopen
    const reopenRes = await reopenRoute(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.code}/reopen`, {
        method: "POST",
        headers: { "x-admin-key": adminKey },
      }),
      { params: Promise.resolve({ id: poll.code }) },
    );
    expect(reopenRes.status).toBe(200);
    const reopenJson = (await reopenRes.json()) as { data: { status: string } };
    expect(reopenJson.data.status).toBe("OPEN");

    // Extend via PATCH
    const futureIso = new Date(Date.now() + 3_600_000).toISOString();
    const patchBody = JSON.stringify({ closesAt: futureIso });
    const patchRes = await patchRoute(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.code}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(patchBody)),
          "x-admin-key": adminKey,
        },
        body: patchBody,
      }),
      { params: Promise.resolve({ id: poll.code }) },
    );
    expect(patchRes.status).toBe(200);
    const patchJson = (await patchRes.json()) as { data: { closesAt: string | null } };
    expect(patchJson.data.closesAt).toBe(futureIso);
  });

  it("honours 2-second late-vote grace boundary at closesAt", async () => {
    const createdAt = new Date(Date.now() - 60_000);
    const closesAt = new Date(Date.now() - 500); // closed 500ms ago (within 2s grace)

    const poll = await db.poll.create({
      data: {
        code: `GR${Date.now().toString().slice(-5)}`,
        question: "Grace boundary test?",
        type: "SINGLE",
        status: "OPEN",
        createdAt,
        closesAt,
        options: {
          create: [
            { label: "A", position: 0 },
            { label: "B", position: 1 },
          ],
        },
      },
      include: { options: true },
    });
    createdPollIds.push(poll.id);

    const optId = poll.options[0]?.id ?? "";

    // Within 2s grace (500ms after closesAt) -> accepted
    const okReceipt = await voteService.castVote(
      poll.id,
      { kind: "single", optionId: optId },
      { kind: "anonymous", voterId: `grace-ok-${Date.now()}` },
      {
        ip: "127.0.0.1",
        userAgent: "vitest",
        requestId: "r-grace-1",
        receivedAt: new Date(closesAt.getTime() + 500),
      },
    );
    expect(okReceipt.voteId).toBeTruthy();

    // Beyond 2s grace (3s after closesAt) -> rejected POLL_CLOSED
    await expect(
      voteService.castVote(
        poll.id,
        { kind: "single", optionId: optId },
        { kind: "anonymous", voterId: `grace-late-${Date.now()}` },
        {
          ip: "127.0.0.1",
          userAgent: "vitest",
          requestId: "r-grace-2",
          receivedAt: new Date(closesAt.getTime() + 3_000),
        },
      ),
    ).rejects.toMatchObject({ status: 409, code: "POLL_CLOSED" });
  });

  it("sweepExpiredPolls is idempotent and /api/internal/sweep enforces secret", async () => {
    const pastCreated = new Date(Date.now() - 120_000);
    // Use a future closesAt + explicit sweepTime so parallel `closeExpiredPolls(new Date())`
    // in db-constraints.test.ts cannot close this poll before the first sweep runs.
    const futureCloses = new Date(Date.now() + 60_000);
    const sweepTime = new Date(futureCloses.getTime() + 1_000);

    const poll = await db.poll.create({
      data: {
        code: `SW${Date.now().toString().slice(-5)}`,
        question: "Sweeper idempotency test?",
        type: "SINGLE",
        status: "OPEN",
        createdAt: pastCreated,
        closesAt: futureCloses,
        options: {
          create: [
            { label: "A", position: 0 },
            { label: "B", position: 1 },
          ],
        },
      },
    });
    createdPollIds.push(poll.id);

    const publishSpy = vi.fn().mockResolvedValue(undefined);
    const realAdapter = realtimeMod.getRealtimeAdapter();
    const spy = vi.spyOn(realtimeMod, "getRealtimeAdapter").mockReturnValue({
      ...realAdapter,
      publish: publishSpy,
    });

    const firstSweep = await sweepExpiredPolls(sweepTime);
    expect(firstSweep.sweptIds).toContain(poll.id);
    expect(publishSpy).toHaveBeenCalledWith(
      `results:${poll.id}`,
      expect.objectContaining({ type: "status" }),
    );

    publishSpy.mockClear();

    const secondSweep = await sweepExpiredPolls(sweepTime);
    expect(secondSweep.sweptIds).not.toContain(poll.id);
    expect(publishSpy).not.toHaveBeenCalledWith(`results:${poll.id}`, expect.anything());

    spy.mockRestore();

    // Protected route rejects bad secret
    const badRes = await sweepRoute(
      new NextRequest("http://localhost:3000/api/internal/sweep", {
        method: "POST",
        headers: { "x-cron-secret": "wrong" },
      }),
      { params: Promise.resolve({}) },
    );
    expect(badRes.status).toBe(401);

    // Protected route succeeds with valid secret
    const goodRes = await sweepRoute(
      new NextRequest("http://localhost:3000/api/internal/sweep", {
        method: "POST",
        headers: { "x-cron-secret": process.env.CRON_SECRET ?? env.AUTH_SECRET },
      }),
      { params: Promise.resolve({}) },
    );
    expect(goodRes.status).toBe(200);
  });
});
