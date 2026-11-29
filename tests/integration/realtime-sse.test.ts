// @vitest-environment node
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it } from "vitest";
import type { ResultsSnapshot } from "@/contracts";
import { db } from "@/lib/db";
import { createSignedVoterCookie } from "@/lib/http";
import { GET as getStream } from "@/app/api/v1/polls/[id]/stream/route";
import { voteService } from "@/modules/votes/service";

function parseSseFrames(chunk: string): Array<{ id?: string; event?: string; data?: string }> {
  const frames: Array<{ id?: string; event?: string; data?: string }> = [];
  const blocks = chunk.split("\n\n").filter((b) => b.trim().length > 0);
  for (const block of blocks) {
    if (block.startsWith(":")) continue;
    const frame: { id?: string; event?: string; data?: string } = {};
    for (const line of block.split("\n")) {
      if (line.startsWith("id: ")) frame.id = line.slice(4);
      else if (line.startsWith("event: ")) frame.event = line.slice(7);
      else if (line.startsWith("data: ")) frame.data = line.slice(6);
    }
    if (frame.event && frame.data) {
      frames.push(frame);
    }
  }
  return frames;
}

describe("Feature 3 — SSE 3-client fan-out and monotonic versions", () => {
  const createdPollIds: string[] = [];

  afterAll(async () => {
    if (createdPollIds.length > 0) {
      await db.poll.deleteMany({ where: { id: { in: createdPollIds } } });
    }
  });

  it("opens 3 SSE clients, casts 20 votes, and all 3 end with identical final counts without backwards versions", async () => {
    const poll = await db.poll.create({
      data: {
        code: `SSE${Date.now().toString().slice(-4)}`,
        question: "SSE 3-client test?",
        type: "SINGLE",
        status: "OPEN",
        options: {
          create: [
            { label: "One", position: 0 },
            { label: "Two", position: 1 },
          ],
        },
      },
      include: { options: { orderBy: { position: "asc" } } },
    });
    createdPollIds.push(poll.id);

    const opt1 = poll.options[0]?.id ?? "";
    const opt2 = poll.options[1]?.id ?? "";

    const controllers = [new AbortController(), new AbortController(), new AbortController()];
    const clientVersions: number[][] = [[], [], []];
    const finalSnapshots: Array<ResultsSnapshot | null> = [null, null, null];

    const responses = await Promise.all(
      controllers.map((ctrl, idx) => {
        const cookie = createSignedVoterCookie().signedValue;
        const req = new NextRequest(`http://localhost:3000/api/v1/polls/${poll.id}/stream`, {
          headers: { cookie: `pp_voter=${cookie}` },
          signal: ctrl.signal,
        });
        return getStream(req, { params: Promise.resolve({ id: poll.id }) }).then((res) => ({
          idx,
          res,
        }));
      }),
    );

    const readers = responses.map(({ idx, res }) => {
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toContain("text/event-stream");
      const reader = res.body?.getReader();
      expect(reader).toBeDefined();
      return { idx, reader: reader! };
    });

    const decoder = new TextDecoder();
    const readLoops = readers.map(async ({ idx, reader }) => {
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lastSep = buffer.lastIndexOf("\n\n");
        if (lastSep === -1) continue;

        const complete = buffer.slice(0, lastSep + 2);
        buffer = buffer.slice(lastSep + 2);

        for (const frame of parseSseFrames(complete)) {
          if (frame.event === "results" && frame.data) {
            const snap = JSON.parse(frame.data) as ResultsSnapshot;
            clientVersions[idx]?.push(snap.version);
            finalSnapshots[idx] = snap;
          }
        }

        if ((finalSnapshots[idx]?.totalVotes ?? 0) >= 20) {
          controllers[idx]?.abort();
          break;
        }
      }
    });

    // Give subscriptions a moment to settle, then cast 20 votes
    await new Promise((r) => setTimeout(r, 100));

    for (let i = 0; i < 20; i++) {
      await voteService.castVote(
        poll.id,
        { kind: "single", optionId: i % 2 === 0 ? opt1 : opt2 },
        { kind: "anonymous", voterId: `sse-voter-${i}-${Date.now()}` },
        { ip: "127.0.0.1", userAgent: "vitest", requestId: `sse-req-${i}` },
      );
    }

    await Promise.race([
      Promise.all(readLoops),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("Timed out waiting for SSE final snapshots")), 8_000),
      ),
    ]);

    for (let i = 0; i < 3; i++) {
      const versions = clientVersions[i] ?? [];
      expect(versions.length).toBeGreaterThan(0);
      for (let j = 1; j < versions.length; j++) {
        expect(versions[j] ?? 0).toBeGreaterThanOrEqual(versions[j - 1] ?? 0);
      }
      expect(finalSnapshots[i]?.totalVotes).toBe(20);
      expect(finalSnapshots[i]?.options[0]?.count).toBe(10);
      expect(finalSnapshots[i]?.options[1]?.count).toBe(10);
    }
  }, 15_000);
});
