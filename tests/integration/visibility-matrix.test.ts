import crypto from "crypto";
import type { ResultsVisibility } from "@prisma/client";
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createSignedVoterCookie } from "@/lib/http";
import { GET as getPoll } from "@/app/api/v1/polls/[id]/route";
import { GET as getResults } from "@/app/api/v1/polls/[id]/results/route";
import { POST as castVoteRoute } from "@/app/api/v1/polls/[id]/votes/route";

describe("Feature 7 — Visibility matrix across REST endpoints", () => {
  const createdPollIds: string[] = [];

  afterAll(async () => {
    if (createdPollIds.length > 0) {
      await db.poll.deleteMany({ where: { id: { in: createdPollIds } } });
    }
  });

  const modes: Array<{
    mode: ResultsVisibility;
    anonCanSeeOpen: boolean;
    voterCanSeeOpen: boolean;
    otherCanSeeOpen: boolean;
  }> = [
    { mode: "ALWAYS", anonCanSeeOpen: true, voterCanSeeOpen: true, otherCanSeeOpen: true },
    { mode: "AFTER_VOTE", anonCanSeeOpen: false, voterCanSeeOpen: true, otherCanSeeOpen: false },
    { mode: "AFTER_CLOSE", anonCanSeeOpen: false, voterCanSeeOpen: false, otherCanSeeOpen: false },
    { mode: "CREATOR_ONLY", anonCanSeeOpen: false, voterCanSeeOpen: false, otherCanSeeOpen: false },
  ];

  it.each(modes)(
    "enforces $mode across GET /polls/[id], GET /results, and POST /votes",
    async ({ mode, anonCanSeeOpen, voterCanSeeOpen, otherCanSeeOpen }) => {
      const adminKey = `adm-${mode}-${Date.now()}`;
      const adminKeyHash = crypto.createHash("sha256").update(adminKey).digest("hex");

      const poll = await db.poll.create({
        data: {
          code: `V${mode.slice(0, 2)}${Date.now().toString().slice(-4)}`,
          adminKeyHash,
          question: `Visibility matrix ${mode}?`,
          type: "SINGLE",
          status: "OPEN",
          resultsVisibility: mode,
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

      const anonCookie = createSignedVoterCookie().signedValue;
      const voterCookie = createSignedVoterCookie().signedValue;
      const otherCookie = createSignedVoterCookie().signedValue;

      // 1. Anonymous (not voted)
      const anonPollRes = await getPoll(
        new NextRequest(`http://localhost:3000/api/v1/polls/${poll.code}`, {
          headers: { cookie: `pp_voter=${anonCookie}` },
        }),
        { params: Promise.resolve({ id: poll.code }) },
      );
      const anonPollJson = (await anonPollRes.json()) as {
        data: { totalVotes: number | null; viewer: { canSeeResults: boolean } };
      };
      expect(anonPollRes.headers.get("X-Results-Scope")).toBe("viewer");
      expect(anonPollJson.data.viewer.canSeeResults).toBe(anonCanSeeOpen);
      expect(anonPollJson.data.totalVotes === null).toBe(!anonCanSeeOpen);

      const anonResultsRes = await getResults(
        new NextRequest(`http://localhost:3000/api/v1/polls/${poll.code}/results`, {
          headers: { cookie: `pp_voter=${anonCookie}` },
        }),
        { params: Promise.resolve({ id: poll.code }) },
      );
      expect(anonResultsRes.status).toBe(anonCanSeeOpen ? 200 : 403);

      // 2. Voter casts vote -> check POST /votes response + GET /results
      const voteBody = JSON.stringify({ kind: "single", optionId: poll.options[0]?.id });
      const voteRes = await castVoteRoute(
        new NextRequest(`http://localhost:3000/api/v1/polls/${poll.code}/votes`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Length": String(Buffer.byteLength(voteBody)),
            cookie: `pp_voter=${voterCookie}`,
          },
          body: voteBody,
        }),
        { params: Promise.resolve({ id: poll.code }) },
      );
      expect(voteRes.status).toBe(201);
      const voteJson = (await voteRes.json()) as { data: { results: unknown | null } };
      expect(voteJson.data.results !== null).toBe(voterCanSeeOpen);

      const voterResultsRes = await getResults(
        new NextRequest(`http://localhost:3000/api/v1/polls/${poll.code}/results`, {
          headers: { cookie: `pp_voter=${voterCookie}` },
        }),
        { params: Promise.resolve({ id: poll.code }) },
      );
      expect(voterResultsRes.status).toBe(voterCanSeeOpen ? 200 : 403);

      // 3. Other voter (different cookie)
      const otherResultsRes = await getResults(
        new NextRequest(`http://localhost:3000/api/v1/polls/${poll.code}/results`, {
          headers: { cookie: `pp_voter=${otherCookie}` },
        }),
        { params: Promise.resolve({ id: poll.code }) },
      );
      expect(otherResultsRes.status).toBe(otherCanSeeOpen ? 200 : 403);

      // 4. Owner (always sees results + X-Results-Scope: owner)
      const ownerResultsRes = await getResults(
        new NextRequest(`http://localhost:3000/api/v1/polls/${poll.code}/results`, {
          headers: { "x-admin-key": adminKey },
        }),
        { params: Promise.resolve({ id: poll.code }) },
      );
      expect(ownerResultsRes.status).toBe(200);
      expect(ownerResultsRes.headers.get("X-Results-Scope")).toBe("owner");
    },
  );
});
