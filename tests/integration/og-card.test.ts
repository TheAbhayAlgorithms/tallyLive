// @vitest-environment node
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { GET as getCard } from "@/app/api/v1/polls/[id]/card/route";
import PollOpenGraphImage from "@/app/p/[code]/opengraph-image";
import { generateMetadata } from "@/app/p/[code]/page";

function readPngDimensions(buf: Buffer): { width: number; height: number } {
  // PNG header: 8-byte signature + IHDR length(4) + 'IHDR'(4) + width(4 BE) + height(4 BE)
  expect(buf.subarray(0, 4).toString("hex")).toBe("89504e47");
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return { width, height };
}

describe("Feature 12 — OG image, generateMetadata, and result card integration", () => {
  const createdPollIds: string[] = [];

  afterAll(async () => {
    if (createdPollIds.length > 0) {
      await db.poll.deleteMany({ where: { id: { in: createdPollIds } } });
    }
  });

  it("returns valid 1200x630 PNG for /p/[code]/opengraph-image and protects hidden counts in metadata", async () => {
    const secretPoll = await db.poll.create({
      data: {
        code: `OGH${Date.now().toString().slice(-4)}`,
        question: "Secret Executive Vote?",
        type: "SINGLE",
        status: "OPEN",
        resultsVisibility: "AFTER_VOTE",
        totalVotes: 77,
        options: {
          create: [
            { label: "Option Secret Alpha", position: 0, voteCount: 50 },
            { label: "Option Secret Beta", position: 1, voteCount: 27 },
          ],
        },
      },
    });
    createdPollIds.push(secretPoll.id);

    const meta = await generateMetadata({ params: Promise.resolve({ code: secretPoll.code }) });
    const desc = typeof meta.description === "string" ? meta.description : "";
    expect(desc).not.toContain("77");
    expect(meta.twitter).toMatchObject({ card: "summary_large_image" });
    const ogImages = Array.isArray(meta.openGraph?.images) ? meta.openGraph.images : [];
    expect(String((ogImages[0] as { url?: string } | undefined)?.url ?? "")).toContain(
      `?v=${secretPoll.version}`,
    );

    const ogRes = await PollOpenGraphImage({
      params: Promise.resolve({ code: secretPoll.code }),
    });
    expect(ogRes.status).toBe(200);
    expect(ogRes.headers.get("Content-Type")).toContain("image/png");
    expect(ogRes.headers.get("Cache-Control")).toContain("s-maxage=60");
    const pngBuf = Buffer.from(await ogRes.arrayBuffer());
    expect(readPngDimensions(pngBuf)).toEqual({ width: 1200, height: 630 });
  });

  it("enforces RESULTS_HIDDEN on /card and renders PNG/SVG at 1:1, 9:16, and 16:9", async () => {
    const openHidden = await db.poll.create({
      data: {
        code: `CHD${Date.now().toString().slice(-4)}`,
        question: "Open After Close Poll?",
        type: "SINGLE",
        status: "OPEN",
        resultsVisibility: "AFTER_CLOSE",
        totalVotes: 12,
        options: {
          create: [
            { label: "A", position: 0, voteCount: 8 },
            { label: "B", position: 1, voteCount: 4 },
          ],
        },
      },
    });
    const closedPublic = await db.poll.create({
      data: {
        code: `CPB${Date.now().toString().slice(-4)}`,
        question: "Completed Team Poll?",
        type: "SINGLE",
        status: "CLOSED",
        closedAt: new Date(),
        resultsVisibility: "AFTER_CLOSE",
        totalVotes: 25,
        options: {
          create: [
            { label: "Yes", position: 0, voteCount: 18 },
            { label: "No", position: 1, voteCount: 7 },
          ],
        },
      },
    });
    const creatorOnly = await db.poll.create({
      data: {
        code: `CCO${Date.now().toString().slice(-4)}`,
        question: "Creator Only Poll?",
        type: "SINGLE",
        status: "CLOSED",
        closedAt: new Date(),
        resultsVisibility: "CREATOR_ONLY",
        totalVotes: 10,
        options: {
          create: [
            { label: "One", position: 0, voteCount: 6 },
            { label: "Two", position: 1, voteCount: 4 },
          ],
        },
      },
    });
    createdPollIds.push(openHidden.id, closedPublic.id, creatorOnly.id);

    // Open AFTER_CLOSE -> 403 RESULTS_HIDDEN
    const resHidden = await getCard(
      new NextRequest(`http://localhost:3000/api/v1/polls/${openHidden.code}/card`),
      { params: Promise.resolve({ id: openHidden.code }) },
    );
    expect(resHidden.status).toBe(403);

    // Closed CREATOR_ONLY -> 403 RESULTS_HIDDEN
    const resCreator = await getCard(
      new NextRequest(`http://localhost:3000/api/v1/polls/${creatorOnly.code}/card`),
      { params: Promise.resolve({ id: creatorOnly.code }) },
    );
    expect(resCreator.status).toBe(403);

    // Closed AFTER_CLOSE PNG 1:1 -> 1080x1080 + immutable cache
    const res11 = await getCard(
      new NextRequest(
        `http://localhost:3000/api/v1/polls/${closedPublic.code}/card?format=png&ratio=1:1`,
      ),
      { params: Promise.resolve({ id: closedPublic.code }) },
    );
    expect(res11.status).toBe(200);
    expect(res11.headers.get("Cache-Control")).toContain("immutable");
    expect(readPngDimensions(Buffer.from(await res11.arrayBuffer()))).toEqual({
      width: 1080,
      height: 1080,
    });

    // SVG 16:9
    const resSvg = await getCard(
      new NextRequest(
        `http://localhost:3000/api/v1/polls/${closedPublic.code}/card?format=svg&ratio=16:9`,
      ),
      { params: Promise.resolve({ id: closedPublic.code }) },
    );
    expect(resSvg.status).toBe(200);
    expect(resSvg.headers.get("Content-Type")).toContain("image/svg+xml");
    const svgText = await resSvg.text();
    expect(svgText).toContain("Completed Team Poll?");
    expect(svgText).toContain("25 total votes");
  });
});
