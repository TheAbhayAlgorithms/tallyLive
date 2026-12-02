import zlib from "zlib";
import { describe, expect, it } from "vitest";
import {
  formatCsvRow,
  sanitizeCsvCell,
  slugifyFilename,
  UTF8_BOM,
} from "@/modules/export/csv";
import type { VoteExportRecord } from "@/modules/export/repo";
import {
  createCsvExportStream,
  createJsonExportStream,
  mapVoteRecordToExportRow,
} from "@/modules/export/service";
import { buildXlsxWorkbook } from "@/modules/export/xlsx";
import {
  CreateTemplateInputSchema,
  TEMPLATE_CATEGORIES,
  TemplatePayloadSchema,
} from "@/modules/templates/schema";

/**
 * Minimal ZIP entry parser for verifying generated OOXML `.xlsx` buffers in tests.
 */
function extractZipEntryStrings(zipBytes: Uint8Array): Map<string, string> {
  const buf = Buffer.from(zipBytes);
  const files = new Map<string, string>();
  let offset = 0;

  while (offset + 30 <= buf.length) {
    const sig = buf.readUInt32LE(offset);
    if (sig !== 0x04034b50) break;

    const method = buf.readUInt16LE(offset + 8);
    const compressedSize = buf.readUInt32LE(offset + 18);
    const nameLen = buf.readUInt16LE(offset + 26);
    const extraLen = buf.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const nameEnd = nameStart + nameLen;
    const dataStart = nameEnd + extraLen;
    const dataEnd = dataStart + compressedSize;

    const filename = buf.subarray(nameStart, nameEnd).toString("utf8");
    const payload = buf.subarray(dataStart, dataEnd);
    const raw = method === 8 ? zlib.inflateRawSync(payload) : payload;
    files.set(filename, raw.toString("utf8"));

    offset = dataEnd;
  }

  return files;
}

describe("CSV export helpers", () => {
  it("neutralizes spreadsheet formula injection prefixes (=, +, -, @, tab, CR)", () => {
    expect(sanitizeCsvCell("=cmd|' /C calc'!A0")).toBe("'=cmd|' /C calc'!A0");
    expect(sanitizeCsvCell("+1+2")).toBe("'+1+2");
    expect(sanitizeCsvCell("-10*2")).toBe("'-10*2");
    expect(sanitizeCsvCell("@SUM(A1:A10)")).toBe("'@SUM(A1:A10)");
    expect(sanitizeCsvCell("\tcmd")).toBe("'\tcmd");
    // Leading CR gets prefixed and quoted because CR triggers quoting
    expect(sanitizeCsvCell("\rcmd")).toBe(`"'\rcmd"`);
  });

  it("quotes commas, double quotes, and newlines while preserving unicode & emoji", () => {
    expect(sanitizeCsvCell('Pizza, "extra" cheese')).toBe('"Pizza, ""extra"" cheese"');
    expect(sanitizeCsvCell("Line 1\nLine 2")).toBe('"Line 1\nLine 2"');
    expect(sanitizeCsvCell("Café 🚀 日本語")).toBe("Café 🚀 日本語");
    expect(sanitizeCsvCell(null)).toBe("");
    expect(sanitizeCsvCell(undefined)).toBe("");
  });

  it("formats CRLF rows and slugifies filenames safely", () => {
    expect(UTF8_BOM).toBe("\uFEFF");
    expect(formatCsvRow(["Option A", "=bad", 42])).toBe("Option A,'=bad,42\r\n");

    const now = new Date("2026-12-02T12:00:00.000Z");
    expect(slugifyFilename("Q1 Roadmap & Café Priorities! 🚀", now)).toBe(
      "q1-roadmap-cafe-priorities-2026-12-02",
    );
    expect(slugifyFilename("!!!", now)).toBe("poll-export-2026-12-02");
  });
});

describe("XLSX workbook builder", () => {
  it("builds a valid ZIP archive with Meta, Summary, and Votes sheets and neutralizes formulas", () => {
    const buffer = buildXlsxWorkbook([
      {
        name: "Meta",
        rows: [
          ["Question", "=1+1"],
          ["Total Votes", 5],
        ],
      },
      {
        name: "Summary",
        rows: [
          ["Option", "Votes", "Percent"],
          ["Alpha", 5, 100],
        ],
      },
      {
        name: "Votes",
        rows: [
          ["voteId", "text"],
          ["v1", "@EVIL()"],
        ],
      },
    ]);

    expect(buffer[0]).toBe(0x50); // 'P'
    expect(buffer[1]).toBe(0x4b); // 'K'

    const entries = extractZipEntryStrings(buffer);
    expect(entries.has("[Content_Types].xml")).toBe(true);
    expect(entries.has("xl/workbook.xml")).toBe(true);

    const sheet1 = entries.get("xl/worksheets/sheet1.xml") ?? "";
    const sheet2 = entries.get("xl/worksheets/sheet2.xml") ?? "";
    const sheet3 = entries.get("xl/worksheets/sheet3.xml") ?? "";

    expect(sheet1).toContain('t="inlineStr"');
    expect(sheet1).toContain("&#39;=1+1");
    expect(sheet2).toContain("<v>5</v>");
    expect(sheet3).toContain("&#39;@EVIL()");
  });
});

describe("Streaming export pipelines (CSV & JSON)", () => {
  it("streams 200,000 raw vote rows in chunks with bounded heap growth", async () => {
    const TOTAL_ROWS = 200_000;
    const BATCH_SIZE = 2000;
    const fixedDate = new Date("2026-12-01T10:00:00.000Z");

    let served = 0;
    const fetchBatch = async (
      _pollId: string,
      cursorId: string | null,
      take: number,
    ): Promise<VoteExportRecord[]> => {
      const startIdx = cursorId ? Number(cursorId.slice(1)) + 1 : 0;
      if (startIdx >= TOTAL_ROWS) return [];
      const count = Math.min(take, TOTAL_ROWS - startIdx);
      const batch: VoteExportRecord[] = new Array(count);
      for (let i = 0; i < count; i++) {
        const idx = startIdx + i;
        served += 1;
        batch[i] = {
          id: `v${idx}`,
          createdAt: fixedDate,
          voterId: `anon-${idx}`,
          userId: null,
          country: null,
          user: null,
          choices: [
            {
              rank: null,
              text: idx === 0 ? "=cmd()" : null,
              option: { label: "Option A" },
            },
          ],
        };
      }
      return batch;
    };

    const startHeap = process.memoryUsage().heapUsed;
    let peakHeap = startHeap;

    const stream = createCsvExportStream({
      meta: {
        pollId: "poll-stream-test",
        code: "str123",
        question: "Large scale test",
        type: "SINGLE",
        status: "OPEN",
        totalVotes: TOTAL_ROWS,
        exportedAt: fixedDate.toISOString(),
        schemaVersion: "1.0",
      },
      summary: [{ option: "Option A", count: TOTAL_ROWS, percent: 100 }],
      scope: "raw",
      pollId: "poll-stream-test",
      includeCountry: false,
      includeVoterIdentity: false,
      batchSize: BATCH_SIZE,
      fetchBatch,
    });

    const reader = stream.getReader();
    const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
    let totalBytes = 0;
    let rowLineCount = 0;
    let firstChunkText = "";
    let firstBytes: number[] = [];

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      const chunkText = decoder.decode(value);
      if (!firstChunkText) {
        firstChunkText = chunkText;
        firstBytes = [value[0] ?? 0, value[1] ?? 0, value[2] ?? 0];
      } else {
        // Count emitted vote rows in data chunks (each row ends with \r\n)
        for (let i = 0; i < chunkText.length; i++) {
          if (chunkText.charCodeAt(i) === 10) rowLineCount += 1;
        }
      }
      const currentHeap = process.memoryUsage().heapUsed;
      if (currentHeap > peakHeap) peakHeap = currentHeap;
    }

    expect(served).toBe(TOTAL_ROWS);
    expect(rowLineCount).toBe(TOTAL_ROWS);
    expect(totalBytes).toBeGreaterThan(10_000_000);
    expect(firstBytes).toEqual([0xef, 0xbb, 0xbf]);
    expect(firstChunkText.startsWith(UTF8_BOM)).toBe(true);
    // Streaming does not retain all 200k rows in memory at once (<150MB delta)
    expect(peakHeap - startHeap).toBeLessThan(150 * 1024 * 1024);
  }, 20_000);

  it("produces valid streamed JSON structure with privacy gating", async () => {
    const fixedDate = new Date("2026-12-01T10:00:00.000Z");
    const anonRow = mapVoteRecordToExportRow(
      {
        id: "vote-1",
        createdAt: fixedDate,
        voterId: "raw-voter-cookie",
        userId: "user-123",
        country: "IN",
        user: { name: "Alice" },
        choices: [{ rank: 1, text: null, option: { label: "Rust" } }],
      },
      { pollId: "poll-1", includeCountry: false, includeVoterIdentity: false },
    );
    expect(anonRow.voterRef).toMatch(/^voter-[a-f0-9]{12}$/);
    expect(anonRow.voterUserId).toBeUndefined();
    expect(anonRow.voterName).toBeUndefined();
    expect(anonRow.country).toBeUndefined();

    const publicRow = mapVoteRecordToExportRow(
      {
        id: "vote-1",
        createdAt: fixedDate,
        voterId: "raw-voter-cookie",
        userId: "user-123",
        country: "IN",
        user: { name: "Alice" },
        choices: [{ rank: 1, text: null, option: { label: "Rust" } }],
      },
      { pollId: "poll-1", includeCountry: true, includeVoterIdentity: true },
    );
    expect(publicRow.voterUserId).toBe("user-123");
    expect(publicRow.voterName).toBe("Alice");
    expect(publicRow.country).toBe("IN");

    const stream = createJsonExportStream({
      meta: {
        pollId: "poll-1",
        code: "json01",
        question: "Favorite language?",
        type: "RANKED",
        status: "OPEN",
        totalVotes: 1,
        exportedAt: fixedDate.toISOString(),
        schemaVersion: "1.0",
      },
      summary: [{ option: "Rust", count: 1, percent: 100 }],
      scope: "raw",
      pollId: "poll-1",
      includeCountry: false,
      includeVoterIdentity: false,
      fetchBatch: async (_pid, cursor) =>
        cursor
          ? []
          : [
              {
                id: "vote-1",
                createdAt: fixedDate,
                voterId: "cookie-1",
                userId: null,
                country: null,
                user: null,
                choices: [{ rank: 1, text: null, option: { label: "Rust" } }],
              },
            ],
    });

    const jsonText = await new Response(stream).text();
    const parsed = JSON.parse(jsonText) as {
      meta: { code: string };
      summary: Array<{ option: string; count: number }>;
      votes: Array<{ voteId: string; options: string; ranks: string }>;
    };
    expect(parsed.meta.code).toBe("json01");
    expect(parsed.summary).toEqual([{ option: "Rust", count: 1, percent: 100 }]);
    expect(parsed.votes).toHaveLength(1);
    expect(parsed.votes[0]?.options).toBe("Rust");
    expect(parsed.votes[0]?.ranks).toBe("1");
  });
});

describe("Template schema validation", () => {
  it("validates payload against poll creation rules and enforces canonical categories", () => {
    expect(TEMPLATE_CATEGORIES).toEqual([
      "Meetings",
      "Team",
      "Education",
      "Events",
      "Product",
      "Fun",
    ]);

    const ok = TemplatePayloadSchema.safeParse({
      question: "What should we focus on next sprint?",
      type: "SINGLE",
      options: ["Performance", "Reliability", "UX"],
      maxSelections: 1,
    });
    expect(ok.success).toBe(true);

    // SINGLE poll with < 2 options must be rejected via CreatePollInputSchema
    const tooFew = TemplatePayloadSchema.safeParse({
      question: "Missing option poll?",
      type: "SINGLE",
      options: ["Only one"],
      maxSelections: 1,
    });
    expect(tooFew.success).toBe(false);

    // Require either pollId or payload on template creation
    const missingBoth = CreateTemplateInputSchema.safeParse({
      title: "My Template",
      category: "Product",
    });
    expect(missingBoth.success).toBe(false);
  });
});
