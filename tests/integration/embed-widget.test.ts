import { NextRequest } from "next/server";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { POST as issueEmbedToken } from "@/app/api/v1/embed/token/route";
import { POST as castVote } from "@/app/api/v1/polls/[id]/votes/route";

describe("Feature 16 — Embed token & third-party voting integration", () => {
  const createdPollIds: string[] = [];

  afterAll(async () => {
    if (createdPollIds.length > 0) {
      await db.poll.deleteMany({ where: { id: { in: createdPollIds } } });
    }
  });

  it("issues embed tokens without setting cookies, enforces allowedOrigins, and deduplicates Bearer votes", async () => {
    const poll = await db.poll.create({
      data: {
        code: `EM${Date.now().toString().slice(-5)}`,
        question: "Embed Widget Poll?",
        type: "SINGLE",
        embedEnabled: true,
        allowedOrigins: ["https://partner.example.com"],
        options: {
          create: [
            { label: "Option A", position: 0 },
            { label: "Option B", position: 1 },
          ],
        },
      },
      include: { options: { orderBy: { position: "asc" } } },
    });
    createdPollIds.push(poll.id);
    const optA = poll.options[0];
    if (!optA) throw new Error("Missing option");

    const tokBody = JSON.stringify({ pollId: poll.id });

    // Disallowed origin -> 403
    const deniedTok = await issueEmbedToken(
      new NextRequest("http://localhost:3000/api/v1/embed/token", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(tokBody)),
          origin: "https://disallowed.example.com",
        },
        body: tokBody,
      }),
      { params: Promise.resolve({}) },
    );
    expect(deniedTok.status).toBe(403);

    // Allowed origin -> 200 and NO pp_voter cookie
    const okTok = await issueEmbedToken(
      new NextRequest("http://localhost:3000/api/v1/embed/token", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(tokBody)),
          origin: "https://partner.example.com",
        },
        body: tokBody,
      }),
      { params: Promise.resolve({}) },
    );
    expect(okTok.status).toBe(200);
    expect(okTok.headers.get("set-cookie")).toBeNull();
    const tokJson = (await okTok.json()) as { data: { token: string } };
    expect(tokJson.data.token).toBeTruthy();

    // Vote using Bearer embed token -> 201
    const voteBody = JSON.stringify({ kind: "single", optionId: optA.id });
    const voteRes = await castVote(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}/votes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(voteBody)),
          "Idempotency-Key": `emb-v1-${Date.now()}-abcdef`,
          Authorization: `Bearer ${tokJson.data.token}`,
        },
        body: voteBody,
      }),
      { params: Promise.resolve({ id: poll.id }) },
    );
    expect(voteRes.status).toBe(201);

    // Second vote with same Bearer token -> 409 ALREADY_VOTED
    const dupRes = await castVote(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}/votes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(voteBody)),
          "Idempotency-Key": `emb-v2-${Date.now()}-abcdef`,
          Authorization: `Bearer ${tokJson.data.token}`,
        },
        body: voteBody,
      }),
      { params: Promise.resolve({ id: poll.id }) },
    );
    expect(dupRes.status).toBe(409);

    // Token issued for poll A must get 403 when voting on poll B
    const pollB = await db.poll.create({
      data: {
        code: `EB${Date.now().toString().slice(-5)}`,
        question: "Other Embed Poll?",
        type: "SINGLE",
        embedEnabled: true,
        options: {
          create: [
            { label: "Yes", position: 0 },
            { label: "No", position: 1 },
          ],
        },
      },
      include: { options: { orderBy: { position: "asc" } } },
    });
    createdPollIds.push(pollB.id);
    const pollBOpt = pollB.options[0];
    if (!pollBOpt) throw new Error("Missing poll B option");

    const crossPollBody = JSON.stringify({ kind: "single", optionId: pollBOpt.id });
    const crossPollRes = await castVote(
      new NextRequest(`http://localhost:3000/api/v1/polls/${pollB.id}/votes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(crossPollBody)),
          "Idempotency-Key": `emb-v3-${Date.now()}-abcdef`,
          Authorization: `Bearer ${tokJson.data.token}`,
        },
        body: crossPollBody,
      }),
      { params: Promise.resolve({ id: pollB.id }) },
    );
    expect(crossPollRes.status).toBe(403);
  });
});
