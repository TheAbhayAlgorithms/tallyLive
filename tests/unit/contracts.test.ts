import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  CastVoteInputSchema,
  cleanText,
  CreatePollInputSchema,
  CursorSchema,
  IsoDateSchema,
  LimitSchema,
  PollCodeSchema,
  PollIdSchema,
  ResultsSnapshotSchema,
  sanitizeText,
  SseEventSchema,
  UpdatePollInputSchema,
} from "@/contracts";
import { parseBody, parseQuery } from "@/lib/http";

const VALID_CUID = "cm3x9a1b20000abc123def456";
const VALID_CUID_2 = "cm3x9a1b20001abc123def789";
const VALID_UUID = "550e8400-e29b-41d4-a716-446655440000";
const FUTURE_ISO = new Date(Date.now() + 24 * 3_600_000).toISOString();
const FUTURE_ISO_2 = new Date(Date.now() + 48 * 3_600_000).toISOString();
const PAST_ISO = new Date(Date.now() - 3_600_000).toISOString();
const FAR_FUTURE_ISO = new Date(Date.now() + 100 * 24 * 3_600_000).toISOString();
const TEN_K_STRING = "a".repeat(10_000);

describe("sanitizeText & primitives", () => {
  it("strips control/zero-width chars, collapses whitespace, trims, and NFKC-normalizes", () => {
    const dirty = "  \u200BHello\u0000   \t\n  ｗｏｒｌｄ\uFEFF  ";
    expect(sanitizeText(dirty)).toBe("Hello world");

    const parsed = cleanText(1, 50).parse("  👍  ");
    expect(parsed).toBe("👍");
  });

  it.each([
    [PollIdSchema, VALID_CUID, true],
    [PollIdSchema, VALID_UUID, true],
    [PollIdSchema, "bad", false],
    [PollCodeSchema, "7Kp9mQx", true],
    [PollCodeSchema, "0OIl123", false],
    [PollCodeSchema, "short", false],
    [IsoDateSchema, "2026-12-01T12:00:00Z", true],
    [IsoDateSchema, "2026-12-01", false],
    [CursorSchema, "abc_123-XYZ", true],
    [CursorSchema, "bad cursor!", false],
    [LimitSchema, "50", true],
    [LimitSchema, "101", false],
  ])("validates primitive %#", (schema, input, expected) => {
    expect(schema.safeParse(input).success).toBe(expected);
  });
});

describe("CreatePollInputSchema (table-driven)", () => {
  const validCases: Array<[string, unknown]> = [
    [
      "single choice with 2 options",
      {
        question: "Best language?",
        type: "SINGLE",
        options: [{ label: "TypeScript" }, { label: "Rust" }],
      },
    ],
    [
      "emoji-only option labels",
      {
        question: "How was the demo?",
        type: "SINGLE",
        options: [{ label: "🔥" }, { label: "👍" }, { label: "🚀" }],
      },
    ],
    [
      "multiple choice with maxSelections <= options.length",
      {
        question: "Pick up to 2 frameworks",
        type: "MULTIPLE",
        maxSelections: 2,
        options: [{ label: "Next.js" }, { label: "Remix" }, { label: "Astro" }],
      },
    ],
    [
      "wordcloud without options",
      {
        question: "One word for today",
        type: "WORDCLOUD",
        options: [],
      },
    ],
    [
      "freetext with future opensAt and closesAt",
      {
        question: "Any feedback?",
        type: "FREETEXT",
        opensAt: FUTURE_ISO,
        closesAt: FUTURE_ISO_2,
      },
    ],
  ];

  it.each(validCases)("accepts valid case: %s", (_name, payload) => {
    const res = CreatePollInputSchema.safeParse(payload);
    expect(res.success).toBe(true);
  });

  const invalidCases: Array<[string, unknown, string?]> = [
    [
      "duplicate option labels differing only by case",
      {
        question: "Yes or no?",
        type: "SINGLE",
        options: [{ label: "Yes" }, { label: "yes" }],
      },
      "options",
    ],
    [
      "maxSelections > options.length",
      {
        question: "Pick options",
        type: "MULTIPLE",
        maxSelections: 4,
        options: [{ label: "A" }, { label: "B" }],
      },
      "maxSelections",
    ],
    [
      "maxSelections > 1 on SINGLE poll",
      {
        question: "Pick one",
        type: "SINGLE",
        maxSelections: 2,
        options: [{ label: "A" }, { label: "B" }],
      },
      "maxSelections",
    ],
    [
      "closesAt in the past",
      {
        question: "Past poll",
        type: "SINGLE",
        options: [{ label: "A" }, { label: "B" }],
        closesAt: PAST_ISO,
      },
      "closesAt",
    ],
    [
      "closesAt more than 90 days ahead",
      {
        question: "Far future poll",
        type: "SINGLE",
        options: [{ label: "A" }, { label: "B" }],
        closesAt: FAR_FUTURE_ISO,
      },
      "closesAt",
    ],
    [
      "closesAt before opensAt",
      {
        question: "Inverted window",
        type: "SINGLE",
        options: [{ label: "A" }, { label: "B" }],
        opensAt: FUTURE_ISO_2,
        closesAt: FUTURE_ISO,
      },
      "closesAt",
    ],
    [
      "10,000-character question",
      {
        question: TEN_K_STRING,
        type: "SINGLE",
        options: [{ label: "A" }, { label: "B" }],
      },
      "question",
    ],
    [
      "options provided on WORDCLOUD poll",
      {
        question: "One word?",
        type: "WORDCLOUD",
        options: [{ label: "Fast" }],
      },
      "options",
    ],
  ];

  it.each(invalidCases)("rejects invalid case: %s", (_name, payload, expectedPath) => {
    const res = CreatePollInputSchema.safeParse(payload);
    expect(res.success).toBe(false);
    if (!res.success && expectedPath) {
      expect(res.error.issues.some((i) => i.path[0] === expectedPath)).toBe(true);
    }
  });
});

describe("CastVoteInputSchema (table-driven)", () => {
  const validVotes: Array<[string, unknown]> = [
    ["single vote", { kind: "single", optionId: VALID_CUID }],
    ["multiple vote", { kind: "multiple", optionIds: [VALID_CUID, VALID_CUID_2] }],
    ["ranked partial vote", { kind: "ranked", ranking: [VALID_CUID] }],
    ["text vote", { kind: "text", text: "  Great release!  " }],
    ["emoji text vote", { kind: "text", text: "🚀" }],
  ];

  it.each(validVotes)("accepts valid vote: %s", (_name, payload) => {
    expect(CastVoteInputSchema.safeParse(payload).success).toBe(true);
  });

  const invalidVotes: Array<[string, unknown]> = [
    ["unknown kind", { kind: "invalid", optionId: VALID_CUID }],
    ["bad optionId on single", { kind: "single", optionId: "not-an-id" }],
    ["duplicate optionIds on multiple", { kind: "multiple", optionIds: [VALID_CUID, VALID_CUID] }],
    ["empty optionIds on multiple", { kind: "multiple", optionIds: [] }],
    ["duplicate ranking on ranked", { kind: "ranked", ranking: [VALID_CUID, VALID_CUID] }],
    ["empty ranking on ranked", { kind: "ranked", ranking: [] }],
    ["whitespace-only text", { kind: "text", text: "   \u200B  " }],
    ["10,000-character text", { kind: "text", text: TEN_K_STRING }],
  ];

  it.each(invalidVotes)("rejects invalid vote: %s", (_name, payload) => {
    expect(CastVoteInputSchema.safeParse(payload).success).toBe(false);
  });
});

describe("UpdatePollInputSchema, ResultsSnapshotSchema, SseEventSchema & HTTP helpers", () => {
  it("validates UpdatePollInputSchema", () => {
    expect(UpdatePollInputSchema.safeParse({ status: "CLOSED" }).success).toBe(true);
    expect(
      UpdatePollInputSchema.safeParse({
        options: [{ label: "Same" }, { label: "same" }],
      }).success,
    ).toBe(false);
  });

  it("validates ResultsSnapshotSchema and SseEventSchema", () => {
    const snapshot = {
      pollId: VALID_CUID,
      status: "OPEN",
      totalVotes: 10,
      options: [
        { id: VALID_CUID, label: "Yes", count: 7, percent: 70 },
        { id: VALID_CUID_2, label: "No", count: 3, percent: 30 },
      ],
      updatedAt: "2026-11-30T12:00:00Z",
      version: 2,
    };
    expect(ResultsSnapshotSchema.safeParse(snapshot).success).toBe(true);
    expect(
      SseEventSchema.safeParse({
        id: "evt_1",
        type: "results",
        ts: "2026-11-30T12:00:00Z",
        payload: snapshot,
      }).success,
    ).toBe(true);
  });

  it("parses request body and query with parseBody / parseQuery", async () => {
    const req = new NextRequest("http://localhost:3000/api/v1/polls?limit=25", {
      method: "POST",
      body: JSON.stringify({ kind: "single", optionId: VALID_CUID }),
    });
    const parsedBody = await parseBody(req, CastVoteInputSchema);
    expect(parsedBody).toEqual({ kind: "single", optionId: VALID_CUID });

    const parsedQuery = parseQuery(req.url, z.object({ limit: LimitSchema }));
    expect(parsedQuery).toEqual({ limit: 25 });
  });
});
