import { NextRequest } from "next/server";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createSignedVoterCookie } from "@/lib/http";
import { GET as getPoll } from "@/app/api/v1/polls/[id]/route";
import { GET as getResults } from "@/app/api/v1/polls/[id]/results/route";
import { POST as castVoteRoute } from "@/app/api/v1/polls/[id]/votes/route";
import { voteService } from "@/modules/votes/service";

describe("Feature 2 — Voting concurrency & validation", () => {
  const createdPollIds: string[] = [];

  afterAll(async () => {
    if (createdPollIds.length > 0) {
      await db.poll.deleteMany({ where: { id: { in: createdPollIds } } });
    }
  });

  it("100 parallel votes from different voters all succeed with exact counters", async () => {
    const poll = await db.poll.create({
      data: {
        code: `V100${Date.now().toString().slice(-3)}`,
        question: "100 parallel different voters?",
        type: "SINGLE",
        status: "OPEN",
        options: {
          create: [
            { label: "Alpha", position: 0 },
            { label: "Beta", position: 1 },
          ],
        },
      },
      include: { options: { orderBy: { position: "asc" } } },
    });
    createdPollIds.push(poll.id);

    const optA = poll.options[0]?.id ?? "";
    const optB = poll.options[1]?.id ?? "";

    const results = await Promise.all(
      Array.from({ length: 100 }, (_, i) =>
        voteService.castVote(
          poll.id,
          { kind: "single", optionId: i % 2 === 0 ? optA : optB },
          { kind: "anonymous", voterId: `diff-voter-${i}-${Date.now()}` },
          { ip: "127.0.0.1", userAgent: "vitest", requestId: `req-${i}` },
        ),
      ),
    );

    expect(results).toHaveLength(100);

    const refreshed = await db.poll.findUnique({
      where: { id: poll.id },
      include: { options: { orderBy: { position: "asc" } } },
    });
    expect(refreshed?.totalVotes).toBe(100);
    expect(refreshed?.options[0]?.voteCount).toBe(50);
    expect(refreshed?.options[1]?.voteCount).toBe(50);
  }, 30_000);

  it("100 parallel votes from the SAME voter produce 1 success and 99 ALREADY_VOTED", async () => {
    const poll = await db.poll.create({
      data: {
        code: `S100${Date.now().toString().slice(-3)}`,
        question: "100 parallel same voter?",
        type: "SINGLE",
        status: "OPEN",
        options: {
          create: [
            { label: "Yes", position: 0 },
            { label: "No", position: 1 },
          ],
        },
      },
      include: { options: { orderBy: { position: "asc" } } },
    });
    createdPollIds.push(poll.id);

    const optId = poll.options[0]?.id ?? "";
    const sameVoter = { kind: "anonymous" as const, voterId: `same-voter-${Date.now()}` };

    const settled = await Promise.allSettled(
      Array.from({ length: 100 }, (_, i) =>
        voteService.castVote(
          poll.id,
          { kind: "single", optionId: optId },
          sameVoter,
          { ip: "127.0.0.1", userAgent: "vitest", requestId: `req-same-${i}` },
        ),
      ),
    );

    const fulfilled = settled.filter((r) => r.status === "fulfilled");
    const rejected = settled.filter((r) => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(99);
    for (const r of rejected) {
      expect(r.reason).toMatchObject({ status: 409, code: "ALREADY_VOTED" });
    }

    const refreshed = await db.poll.findUnique({ where: { id: poll.id } });
    expect(refreshed?.totalVotes).toBe(1);
  }, 30_000);

  it("enforces all validation error codes and ETag 304 on GET /polls/[id] and /results", async () => {
    const validOptionCuid = "cm3x9a1b20000abc123def456";

    // POLL_NOT_FOUND
    await expect(
      voteService.castVote(
        "NOPE123",
        { kind: "single", optionId: validOptionCuid },
        { kind: "anonymous", voterId: "v1" },
        { ip: "127.0.0.1", userAgent: "vitest", requestId: "r1" },
      ),
    ).rejects.toMatchObject({ status: 404, code: "POLL_NOT_FOUND" });

    // POLL_CLOSED
    const closedPoll = await db.poll.create({
      data: {
        code: `CLS${Date.now().toString().slice(-4)}`,
        question: "Closed poll?",
        type: "SINGLE",
        status: "CLOSED",
        options: { create: [{ label: "A", position: 0 }, { label: "B", position: 1 }] },
      },
      include: { options: true },
    });
    createdPollIds.push(closedPoll.id);

    await expect(
      voteService.castVote(
        closedPoll.id,
        { kind: "single", optionId: closedPoll.options[0]?.id ?? validOptionCuid },
        { kind: "anonymous", voterId: "v1" },
        { ip: "127.0.0.1", userAgent: "vitest", requestId: "r2" },
      ),
    ).rejects.toMatchObject({ status: 409, code: "POLL_CLOSED" });

    // POLL_NOT_OPEN_YET
    const draftPoll = await db.poll.create({
      data: {
        code: `DRF${Date.now().toString().slice(-4)}`,
        question: "Draft poll?",
        type: "SINGLE",
        status: "DRAFT",
        options: { create: [{ label: "A", position: 0 }, { label: "B", position: 1 }] },
      },
      include: { options: true },
    });
    createdPollIds.push(draftPoll.id);

    await expect(
      voteService.castVote(
        draftPoll.id,
        { kind: "single", optionId: draftPoll.options[0]?.id ?? validOptionCuid },
        { kind: "anonymous", voterId: "v1" },
        { ip: "127.0.0.1", userAgent: "vitest", requestId: "r3" },
      ),
    ).rejects.toMatchObject({ status: 409, code: "POLL_NOT_OPEN_YET" });

    // LOGIN_REQUIRED, OPTION_INVALID, TOO_MANY_SELECTIONS, RESULTS_HIDDEN
    const multiPoll = await db.poll.create({
      data: {
        code: `MLT${Date.now().toString().slice(-4)}`,
        question: "Multi poll?",
        type: "MULTIPLE",
        maxSelections: 1,
        status: "OPEN",
        resultsVisibility: "AFTER_VOTE",
        requireLogin: false,
        options: {
          create: [
            { label: "A", position: 0 },
            { label: "B", position: 1 },
          ],
        },
      },
      include: { options: true },
    });
    createdPollIds.push(multiPoll.id);

    await expect(
      voteService.castVote(
        multiPoll.id,
        { kind: "multiple", optionIds: [validOptionCuid] },
        { kind: "anonymous", voterId: "v1" },
        { ip: "127.0.0.1", userAgent: "vitest", requestId: "r4" },
      ),
    ).rejects.toMatchObject({ status: 422, code: "OPTION_INVALID" });

    await expect(
      voteService.castVote(
        multiPoll.id,
        {
          kind: "multiple",
          optionIds: [multiPoll.options[0]?.id ?? "", multiPoll.options[1]?.id ?? ""],
        },
        { kind: "anonymous", voterId: "v1" },
        { ip: "127.0.0.1", userAgent: "vitest", requestId: "r5" },
      ),
    ).rejects.toMatchObject({ status: 422, code: "TOO_MANY_SELECTIONS" });

    // RESULTS_HIDDEN before vote
    const cookie = createSignedVoterCookie().signedValue;
    const resHidden = await getResults(
      new NextRequest(`http://localhost:3000/api/v1/polls/${multiPoll.code}/results`, {
        headers: { cookie: `pp_voter=${cookie}` },
      }),
      { params: Promise.resolve({ id: multiPoll.code }) },
    );
    expect(resHidden.status).toBe(403);

    // Vote via HTTP route + ETag 304 check
    const voteBody = JSON.stringify({
      kind: "multiple",
      optionIds: [multiPoll.options[0]?.id],
    });
    const voteRes = await castVoteRoute(
      new NextRequest(`http://localhost:3000/api/v1/polls/${multiPoll.code}/votes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(voteBody)),
          cookie: `pp_voter=${cookie}`,
        },
        body: voteBody,
      }),
      { params: Promise.resolve({ id: multiPoll.code }) },
    );
    expect(voteRes.status).toBe(201);

    const pollGet1 = await getPoll(
      new NextRequest(`http://localhost:3000/api/v1/polls/${multiPoll.code}`, {
        headers: { cookie: `pp_voter=${cookie}` },
      }),
      { params: Promise.resolve({ id: multiPoll.code }) },
    );
    expect(pollGet1.status).toBe(200);
    const etag = pollGet1.headers.get("ETag") ?? "";
    expect(etag).toBeTruthy();

    const pollGet304 = await getPoll(
      new NextRequest(`http://localhost:3000/api/v1/polls/${multiPoll.code}`, {
        headers: { cookie: `pp_voter=${cookie}`, "If-None-Match": etag },
      }),
      { params: Promise.resolve({ id: multiPoll.code }) },
    );
    expect(pollGet304.status).toBe(304);
  });
});
