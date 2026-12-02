import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as authMod from "@/lib/auth";
import { db } from "@/lib/db";
import { GET as exportPoll } from "@/app/api/v1/polls/[id]/export/route";
import { GET as getMeTemplates } from "@/app/api/v1/me/templates/route";
import { DELETE as deleteTemplate } from "@/app/api/v1/templates/[id]/route";
import {
  GET as getTemplates,
  POST as createTemplate,
} from "@/app/api/v1/templates/route";
import { hashAdminKey } from "@/modules/auth/guards";
import { UTF8_BOM } from "@/modules/export/csv";

describe("Feature 17 — Templates & Export API integration", () => {
  const createdPollIds: string[] = [];
  const createdTemplateIds: string[] = [];
  let ownerId = "";
  let otherUserId = "";
  let cappedUserId = "";

  beforeAll(async () => {
    const owner = await db.user.upsert({
      where: { email: "tpl-owner@pollpulse.dev" },
      update: {},
      create: { email: "tpl-owner@pollpulse.dev", name: "Template Owner" },
    });
    const other = await db.user.upsert({
      where: { email: "tpl-other@pollpulse.dev" },
      update: {},
      create: { email: "tpl-other@pollpulse.dev", name: "Other Template User" },
    });
    const capped = await db.user.upsert({
      where: { email: "tpl-capped@pollpulse.dev" },
      update: {},
      create: { email: "tpl-capped@pollpulse.dev", name: "Capped User" },
    });
    ownerId = owner.id;
    otherUserId = other.id;
    cappedUserId = capped.id;
  });

  afterAll(async () => {
    if (createdTemplateIds.length > 0) {
      await db.template.deleteMany({ where: { id: { in: createdTemplateIds } } });
    }
    await db.template.deleteMany({
      where: { ownerId: { in: [ownerId, otherUserId, cappedUserId] } },
    });
    if (createdPollIds.length > 0) {
      await db.poll.deleteMany({ where: { id: { in: createdPollIds } } });
    }
    await db.user.deleteMany({
      where: {
        email: {
          in: [
            "tpl-owner@pollpulse.dev",
            "tpl-other@pollpulse.dev",
            "tpl-capped@pollpulse.dev",
          ],
        },
      },
    });
  });

  function mockSession(userId: string | null) {
    return vi.spyOn(authMod, "auth").mockImplementation(
      (async () =>
        userId
          ? {
              user: { id: userId, email: "tpl-owner@pollpulse.dev", name: "Template Owner" },
              expires: new Date(Date.now() + 60_000).toISOString(),
            }
          : null) as unknown as typeof authMod.auth,
    );
  }

  it("lists >= 20 seeded public templates, supports category/q filters and ETag 304", async () => {
    const res1 = await getTemplates(
      new NextRequest("http://localhost:3000/api/v1/templates"),
      { params: Promise.resolve({}) },
    );
    expect(res1.status).toBe(200);
    const etag = res1.headers.get("ETag");
    expect(etag).toBeTruthy();
    const json1 = (await res1.json()) as {
      data: Array<{ id: string; slug: string; category: string; title: string }>;
    };
    expect(json1.data.length).toBeGreaterThanOrEqual(20);

    // 304 on matching If-None-Match
    const res304 = await getTemplates(
      new NextRequest("http://localhost:3000/api/v1/templates", {
        headers: { "If-None-Match": etag ?? "" },
      }),
      { params: Promise.resolve({}) },
    );
    expect(res304.status).toBe(304);

    // Category filter
    const resProduct = await getTemplates(
      new NextRequest("http://localhost:3000/api/v1/templates?category=Product"),
      { params: Promise.resolve({}) },
    );
    expect(resProduct.status).toBe(200);
    const jsonProduct = (await resProduct.json()) as {
      data: Array<{ category: string }>;
    };
    expect(jsonProduct.data.length).toBeGreaterThanOrEqual(1);
    expect(jsonProduct.data.every((t) => t.category === "Product")).toBe(true);

    // Search filter
    const resSearch = await getTemplates(
      new NextRequest("http://localhost:3000/api/v1/templates?q=retro"),
      { params: Promise.resolve({}) },
    );
    expect(resSearch.status).toBe(200);
    const jsonSearch = (await resSearch.json()) as {
      data: Array<{ title: string }>;
    };
    expect(jsonSearch.data.length).toBeGreaterThanOrEqual(1);
  });

  it("creates, lists, and deletes user templates and enforces the 50-template limit", async () => {
    // Unauthenticated POST rejected
    const anonSpy = mockSession(null);
    const body = JSON.stringify({
      title: "Team Lunch Template",
      category: "Fun",
      payload: {
        question: "Where should we eat lunch?",
        type: "SINGLE",
        options: ["Tacos", "Sushi", "Pizza"],
      },
    });
    const unauthRes = await createTemplate(
      new NextRequest("http://localhost:3000/api/v1/templates", {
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

    // Signed-in create, list, delete lifecycle
    const ownerSpy = mockSession(ownerId);
    let createdId = "";
    try {
      const createRes = await createTemplate(
        new NextRequest("http://localhost:3000/api/v1/templates", {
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
        data: { id: string; title: string; category: string; isPublic: boolean };
      };
      createdId = createJson.data.id;
      createdTemplateIds.push(createdId);
      expect(createJson.data.title).toBe("Team Lunch Template");
      expect(createJson.data.category).toBe("Fun");
      expect(createJson.data.isPublic).toBe(false);

      const listRes = await getMeTemplates(
        new NextRequest("http://localhost:3000/api/v1/me/templates"),
        { params: Promise.resolve({}) },
      );
      expect(listRes.status).toBe(200);
      const listJson = (await listRes.json()) as { data: Array<{ id: string }> };
      expect(listJson.data.some((t) => t.id === createdId)).toBe(true);
    } finally {
      ownerSpy.mockRestore();
    }

    // Other user cannot delete owner's template
    const otherSpy = mockSession(otherUserId);
    try {
      const forbiddenDel = await deleteTemplate(
        new NextRequest(`http://localhost:3000/api/v1/templates/${createdId}`, {
          method: "DELETE",
        }),
        { params: Promise.resolve({ id: createdId }) },
      );
      expect(forbiddenDel.status).toBe(403);
    } finally {
      otherSpy.mockRestore();
    }

    // Owner deletes template -> 204
    const ownerDelSpy = mockSession(ownerId);
    try {
      const delRes = await deleteTemplate(
        new NextRequest(`http://localhost:3000/api/v1/templates/${createdId}`, {
          method: "DELETE",
        }),
        { params: Promise.resolve({ id: createdId }) },
      );
      expect(delRes.status).toBe(204);
    } finally {
      ownerDelSpy.mockRestore();
    }

    // 50-template limit per user -> 403 on 51st
    await db.template.createMany({
      data: Array.from({ length: 50 }, (_, idx) => ({
        slug: `cap-test-${Date.now()}-${idx}`,
        ownerId: cappedUserId,
        title: `Template #${idx + 1}`,
        category: "Team",
        isPublic: false,
        payload: {
          question: `Question ${idx + 1}?`,
          type: "SINGLE",
          options: ["A", "B"],
          maxSelections: 1,
        },
      })),
    });

    const capSpy = mockSession(cappedUserId);
    try {
      const capRes = await createTemplate(
        new NextRequest("http://localhost:3000/api/v1/templates", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Length": String(Buffer.byteLength(body)),
          },
          body,
        }),
        { params: Promise.resolve({}) },
      );
      expect(capRes.status).toBe(403);
    } finally {
      capSpy.mockRestore();
    }
  });

  it("exports polls in CSV, JSON, and XLSX formats with auth + privacy gating + formula sanitization", async () => {
    const rawAdminKey = `exp-admin-${Date.now()}`;
    const poll = await db.poll.create({
      data: {
        code: `EX${Date.now().toString().slice(-5)}`,
        ownerId,
        adminKeyHash: hashAdminKey(rawAdminKey),
        question: "=SUM(1,2) What is our priority?",
        type: "FREETEXT",
        status: "OPEN",
        requireLogin: false,
        publicVotes: false,
        totalVotes: 2,
        options: {
          create: [
            { label: "Speed", position: 0 },
            { label: "+Reliability", position: 1 },
          ],
        },
      },
      include: { options: true },
    });
    createdPollIds.push(poll.id);

    const opt0 = poll.options[0];
    if (!opt0) throw new Error("Missing option");

    await db.vote.create({
      data: {
        pollId: poll.id,
        voterId: "secret-voter-cookie-1",
        country: "US",
        choices: {
          create: {
            optionId: opt0.id,
            text: "=HYPERLINK(\"http://evil.example\")",
          },
        },
      },
    });
    await db.vote.create({
      data: {
        pollId: poll.id,
        voterId: "secret-voter-cookie-2",
        userId: otherUserId,
        choices: {
          create: {
            optionId: opt0.id,
            text: "Normal comment",
          },
        },
      },
    });

    // Unauthenticated without X-Admin-Key -> 403
    const anonSpy = mockSession(null);
    const deniedRes = await exportPoll(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}/export?format=csv`),
      { params: Promise.resolve({ id: poll.id }) },
    );
    anonSpy.mockRestore();
    expect(deniedRes.status).toBe(403);

    // Authorized via X-Admin-Key -> CSV raw
    const csvRes = await exportPoll(
      new NextRequest(
        `http://localhost:3000/api/v1/polls/${poll.id}/export?format=csv&scope=raw`,
        {
          headers: { "X-Admin-Key": rawAdminKey },
        },
      ),
      { params: Promise.resolve({ id: poll.id }) },
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("Content-Type")).toContain("text/csv");
    expect(csvRes.headers.get("Content-Disposition")).toContain(".csv");
    const csvBytes = new Uint8Array(await csvRes.arrayBuffer());
    expect([csvBytes[0], csvBytes[1], csvBytes[2]]).toEqual([0xef, 0xbb, 0xbf]);
    const csvBody = new TextDecoder("utf-8", { ignoreBOM: true }).decode(csvBytes);
    expect(csvBody.startsWith(UTF8_BOM)).toBe(true);
    expect(csvBody).toContain("'=SUM(1,2) What is our priority?");
    expect(csvBody).toContain("'=HYPERLINK(");
    expect(csvBody).toContain("voter-");
    expect(csvBody).not.toContain("secret-voter-cookie-1");
    expect(csvBody).not.toContain("voterUserId");

    // Authorized via owner session -> JSON raw
    const ownerSpy = mockSession(ownerId);
    try {
      const jsonRes = await exportPoll(
        new NextRequest(
          `http://localhost:3000/api/v1/polls/${poll.id}/export?format=json&scope=raw`,
        ),
        { params: Promise.resolve({ id: poll.id }) },
      );
      expect(jsonRes.status).toBe(200);
      expect(jsonRes.headers.get("Content-Type")).toContain("application/json");
      const jsonPayload = (await jsonRes.json()) as {
        meta: { code: string; totalVotes: number };
        summary: Array<{ option: string }>;
        votes: Array<{ voterRef: string; voterUserId?: string; country?: string }>;
      };
      expect(jsonPayload.meta.code).toBe(poll.code);
      expect(jsonPayload.votes).toHaveLength(2);
      expect(jsonPayload.votes[0]?.voterUserId).toBeUndefined();

      // XLSX export
      const xlsxRes = await exportPoll(
        new NextRequest(
          `http://localhost:3000/api/v1/polls/${poll.id}/export?format=xlsx&scope=raw`,
        ),
        { params: Promise.resolve({ id: poll.id }) },
      );
      expect(xlsxRes.status).toBe(200);
      expect(xlsxRes.headers.get("Content-Type")).toBe(
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
      const xlsxBytes = new Uint8Array(await xlsxRes.arrayBuffer());
      expect(xlsxBytes[0]).toBe(0x50);
      expect(xlsxBytes[1]).toBe(0x4b);
    } finally {
      ownerSpy.mockRestore();
    }
  });
});
