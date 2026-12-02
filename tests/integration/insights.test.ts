import { NextRequest } from "next/server";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { redis } from "@/lib/redis";
import { GET as getInsights } from "@/app/api/v1/polls/[id]/insights/route";
import { POST as recordView } from "@/app/api/v1/polls/[id]/view/route";
import { hashAdminKey } from "@/modules/auth/guards";

describe("Feature 19 — Insights & HLL view tracking integration", () => {
  const createdPollIds: string[] = [];

  afterAll(async () => {
    if (createdPollIds.length > 0) {
      for (const id of createdPollIds) {
        await redis.del(`views:hll:${id}`).catch(() => {});
      }
      await db.poll.deleteMany({ where: { id: { in: createdPollIds } } });
    }
  });

  it("tracks HLL unique views while respecting DNT/GPC and aggregates seeded insights for owners only", async () => {
    const rawAdminKey = `ins-key-${Date.now()}`;
    const poll = await db.poll.create({
      data: {
        code: `IN${Date.now().toString().slice(-5)}`,
        adminKeyHash: hashAdminKey(rawAdminKey),
        question: "Insights Test Poll?",
        totalVotes: 6,
        options: {
          create: [
            { label: "Alpha", position: 0, voteCount: 4 },
            { label: "Beta", position: 1, voteCount: 2 },
          ],
        },
      },
      include: { options: { orderBy: { position: "asc" } } },
    });
    createdPollIds.push(poll.id);

    const optA = poll.options[0]!;
    const optB = poll.options[1]!;

    // Seed 6 votes across devices, countries, and sources
    for (let i = 0; i < 4; i++) {
      await db.vote.create({
        data: {
          pollId: poll.id,
          voterId: `ins-v-a-${i}`,
          country: "US",
          deviceClass: "mobile",
          referrerSource: "whatsapp",
          choices: { create: { optionId: optA.id } },
        },
      });
    }
    for (let i = 0; i < 2; i++) {
      await db.vote.create({
        data: {
          pollId: poll.id,
          voterId: `ins-v-b-${i}`,
          country: "IN",
          deviceClass: "desktop",
          referrerSource: "qr",
          choices: { create: { optionId: optB.id } },
        },
      });
    }

    // DNT: 1 skips HLL tracking
    const dntRes = await recordView(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}/view`, {
        method: "POST",
        headers: { dnt: "1" },
      }),
      { params: Promise.resolve({ id: poll.id }) },
    );
    const dntJson = (await dntRes.json()) as { data: { counted: boolean } };
    expect(dntJson.data.counted).toBe(false);

    // Normal view counts in Redis HLL
    const viewRes = await recordView(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}/view`, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: poll.id }) },
    );
    const viewJson = (await viewRes.json()) as { data: { counted: boolean } };
    expect(viewJson.data.counted).toBe(true);

    // Non-owner -> 403
    const deniedRes = await getInsights(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}/insights`),
      { params: Promise.resolve({ id: poll.id }) },
    );
    expect(deniedRes.status).toBe(403);

    // Owner with X-Admin-Key -> 200 with full breakdown
    const okRes = await getInsights(
      new NextRequest(
        `http://localhost:3000/api/v1/polls/${poll.id}/insights?granularity=minute`,
        {
          headers: { "X-Admin-Key": rawAdminKey },
        },
      ),
      { params: Promise.resolve({ id: poll.id }) },
    );
    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as {
      data: {
        totals: { votes: number; uniqueViewers: number };
        devices: Array<{ device: string; count: number }>;
        countries: Array<{ code: string; votes: number }>;
        sources: Array<{ source: string; count: number }>;
        byOption: Array<{ label: string; count: number }>;
      };
    };
    expect(okJson.data.totals.votes).toBe(6);
    expect(okJson.data.totals.uniqueViewers).toBe(1);
    expect(okJson.data.devices).toEqual([
      { device: "mobile", count: 4 },
      { device: "desktop", count: 2 },
    ]);
    expect(okJson.data.countries).toEqual([
      { code: "US", votes: 4 },
      { code: "IN", votes: 2 },
    ]);
    expect(okJson.data.sources).toEqual([
      { source: "whatsapp", count: 4 },
      { source: "qr", count: 2 },
    ]);
  });
});
