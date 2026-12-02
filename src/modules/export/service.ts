import crypto from "crypto";
import { forbidden, gone, notFound } from "@/lib/errors";
import type { Viewer } from "@/lib/http";
import { computeEffectiveStatus } from "@/modules/polls/visibility";
import { computeLargestRemainderPercentages } from "@/modules/votes/rounding";
import { isOwnerOrAdmin } from "@/modules/votes/service";
import { formatCsvRow, slugifyFilename, UTF8_BOM } from "./csv";
import {
  fetchVoteExportBatch,
  getExportPollWithOptions,
  pollHasCountryData,
  type VoteExportRecord,
} from "./repo";
import { buildXlsxWorkbook } from "./xlsx";

export type ExportFormat = "csv" | "json" | "xlsx";
export type ExportScope = "summary" | "raw";

export interface ExportMeta {
  pollId: string;
  code: string;
  question: string;
  type: string;
  status: string;
  totalVotes: number;
  exportedAt: string;
  schemaVersion: string;
}

export interface ExportSummaryRow {
  option: string;
  count: number;
  percent: number;
}

export interface ExportVoteRow {
  voteId: string;
  createdAt: string;
  options: string;
  ranks: string;
  text: string;
  round: string;
  country?: string;
  voterRef: string;
  voterUserId?: string;
  voterName?: string;
}

export type VoteBatchFetcher = (
  pollId: string,
  cursorId: string | null,
  take: number,
) => Promise<VoteExportRecord[]>;

function anonymizeVoterRef(voterId: string, pollId: string): string {
  const digest = crypto
    .createHash("sha256")
    .update(`${pollId}:${voterId}`)
    .digest("hex")
    .slice(0, 12);
  return `voter-${digest}`;
}

export function mapVoteRecordToExportRow(
  vote: VoteExportRecord,
  options: {
    pollId: string;
    includeCountry: boolean;
    includeVoterIdentity: boolean;
  },
): ExportVoteRow {
  const chosenLabels = vote.choices
    .map((c) => c.option?.label)
    .filter((l): l is string => typeof l === "string" && l.length > 0);

  const ranks = vote.choices
    .map((c) => (typeof c.rank === "number" ? String(c.rank) : null))
    .filter((r): r is string => r !== null);

  const texts = vote.choices
    .map((c) => c.text)
    .filter((t): t is string => typeof t === "string" && t.length > 0);

  return {
    voteId: vote.id,
    createdAt: vote.createdAt.toISOString(),
    options: chosenLabels.join("; "),
    ranks: ranks.join("; "),
    text: texts.join(" | "),
    round: "",
    ...(options.includeCountry ? { country: vote.country ?? "" } : {}),
    voterRef: anonymizeVoterRef(vote.voterId, options.pollId),
    ...(options.includeVoterIdentity
      ? {
          voterUserId: vote.userId ?? "",
          voterName: vote.user?.name ?? "",
        }
      : {}),
  };
}

/**
 * Cursor-based async generator yielding mapped export batches without buffering
 * all votes in memory, allowing exports of 200,000–1,000,000 rows in flat heap.
 */
export async function* generateExportBatches(params: {
  pollId: string;
  includeCountry: boolean;
  includeVoterIdentity: boolean;
  batchSize?: number;
  fetchBatch?: VoteBatchFetcher;
}): AsyncGenerator<ExportVoteRow[]> {
  const batchSize = params.batchSize ?? 1000;
  const fetchBatch = params.fetchBatch ?? fetchVoteExportBatch;
  let cursorId: string | null = null;

  while (true) {
    const records = await fetchBatch(params.pollId, cursorId, batchSize);
    if (records.length === 0) {
      break;
    }

    yield records.map((r) =>
      mapVoteRecordToExportRow(r, {
        pollId: params.pollId,
        includeCountry: params.includeCountry,
        includeVoterIdentity: params.includeVoterIdentity,
      }),
    );

    const last = records[records.length - 1];
    if (!last || records.length < batchSize) {
      break;
    }
    cursorId = last.id;
  }
}

export function createCsvExportStream(params: {
  meta: ExportMeta;
  summary: ExportSummaryRow[];
  scope: ExportScope;
  pollId: string;
  includeCountry: boolean;
  includeVoterIdentity: boolean;
  batchSize?: number;
  fetchBatch?: VoteBatchFetcher;
}): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const iterator =
    params.scope === "raw"
      ? generateExportBatches({
          pollId: params.pollId,
          includeCountry: params.includeCountry,
          includeVoterIdentity: params.includeVoterIdentity,
          batchSize: params.batchSize,
          fetchBatch: params.fetchBatch,
        })
      : null;

  let headerSent = false;

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (!headerSent) {
        headerSent = true;
        const lines: string[] = [
          UTF8_BOM,
          formatCsvRow(["# meta", "question", params.meta.question]),
          formatCsvRow(["# meta", "code", params.meta.code]),
          formatCsvRow(["# meta", "type", params.meta.type]),
          formatCsvRow(["# meta", "status", params.meta.status]),
          formatCsvRow(["# meta", "totalVotes", params.meta.totalVotes]),
          formatCsvRow(["# meta", "exportedAt", params.meta.exportedAt]),
          formatCsvRow(["# meta", "schemaVersion", params.meta.schemaVersion]),
          formatCsvRow([]),
          formatCsvRow(["Option", "Votes", "Percent"]),
          ...params.summary.map((s) => formatCsvRow([s.option, s.count, s.percent])),
        ];

        if (params.scope === "raw") {
          lines.push(formatCsvRow([]));
          const rawHeader = [
            "voteId",
            "createdAt",
            "chosenOptions",
            "ranks",
            "text",
            "round",
            ...(params.includeCountry ? ["country"] : []),
            "voterRef",
            ...(params.includeVoterIdentity ? ["voterUserId", "voterName"] : []),
          ];
          lines.push(formatCsvRow(rawHeader));
        }

        controller.enqueue(encoder.encode(lines.join("")));
        if (!iterator) {
          controller.close();
          return;
        }
        return;
      }

      if (!iterator) {
        controller.close();
        return;
      }

      const next = await iterator.next();
      if (next.done) {
        controller.close();
        return;
      }

      let chunk = "";
      for (const row of next.value) {
        const cells: Array<string | number> = [
          row.voteId,
          row.createdAt,
          row.options,
          row.ranks,
          row.text,
          row.round,
          ...(params.includeCountry ? [row.country ?? ""] : []),
          row.voterRef,
          ...(params.includeVoterIdentity
            ? [row.voterUserId ?? "", row.voterName ?? ""]
            : []),
        ];
        chunk += formatCsvRow(cells);
      }
      controller.enqueue(encoder.encode(chunk));
    },
  });
}

export function createJsonExportStream(params: {
  meta: ExportMeta;
  summary: ExportSummaryRow[];
  scope: ExportScope;
  pollId: string;
  includeCountry: boolean;
  includeVoterIdentity: boolean;
  batchSize?: number;
  fetchBatch?: VoteBatchFetcher;
}): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const iterator =
    params.scope === "raw"
      ? generateExportBatches({
          pollId: params.pollId,
          includeCountry: params.includeCountry,
          includeVoterIdentity: params.includeVoterIdentity,
          batchSize: params.batchSize,
          fetchBatch: params.fetchBatch,
        })
      : null;

  let headerSent = false;
  let firstItem = true;

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (!headerSent) {
        headerSent = true;
        if (params.scope === "summary") {
          const payload = JSON.stringify({ meta: params.meta, summary: params.summary }, null, 2);
          controller.enqueue(encoder.encode(payload));
          controller.close();
          return;
        }
        const prefix = `{"meta":${JSON.stringify(params.meta)},"summary":${JSON.stringify(params.summary)},"votes":[`;
        controller.enqueue(encoder.encode(prefix));
        return;
      }

      if (!iterator) {
        controller.close();
        return;
      }

      const next = await iterator.next();
      if (next.done) {
        controller.enqueue(encoder.encode("]}"));
        controller.close();
        return;
      }

      let chunk = "";
      for (const row of next.value) {
        chunk += `${firstItem ? "" : ","}${JSON.stringify(row)}`;
        firstItem = false;
      }
      controller.enqueue(encoder.encode(chunk));
    },
  });
}

export async function buildPollExportResponsePayload(params: {
  idOrCode: string;
  format: ExportFormat;
  scope: ExportScope;
  viewer: Viewer;
  adminKey: string | null;
}) {
  const poll = await getExportPollWithOptions(params.idOrCode);
  if (!poll) throw notFound("Poll not found", "POLL_NOT_FOUND");
  if (poll.deletedAt) throw gone("Poll has been deleted");

  if (!isOwnerOrAdmin(poll, params.viewer, params.adminKey)) {
    throw forbidden("You do not have permission to export this poll");
  }

  const now = new Date();
  const status = computeEffectiveStatus(poll, now);
  const lr =
    poll.type === "MULTIPLE"
      ? null
      : computeLargestRemainderPercentages(
          poll.options.map((o) => ({ id: o.id, count: o.voteCount })),
        );

  const meta: ExportMeta = {
    pollId: poll.id,
    code: poll.code,
    question: poll.question,
    type: poll.type,
    status,
    totalVotes: poll.totalVotes,
    exportedAt: now.toISOString(),
    schemaVersion: "1.0",
  };

  const summary: ExportSummaryRow[] = poll.options.map((opt) => ({
    option: opt.label,
    count: opt.voteCount,
    percent:
      lr !== null
        ? (lr.get(opt.id) ?? 0)
        : poll.totalVotes > 0
          ? Math.min(100, Math.round((opt.voteCount / poll.totalVotes) * 1000) / 10)
          : 0,
  }));

  const includeCountry = await pollHasCountryData(poll.id);
  const includeVoterIdentity = Boolean(poll.requireLogin && poll.publicVotes);
  const filenameBase = slugifyFilename(poll.question, now);

  if (params.format === "csv") {
    return {
      contentType: "text/csv; charset=utf-8",
      filename: `${filenameBase}.csv`,
      body: createCsvExportStream({
        meta,
        summary,
        scope: params.scope,
        pollId: poll.id,
        includeCountry,
        includeVoterIdentity,
      }),
    };
  }

  if (params.format === "json") {
    return {
      contentType: "application/json; charset=utf-8",
      filename: `${filenameBase}.json`,
      body: createJsonExportStream({
        meta,
        summary,
        scope: params.scope,
        pollId: poll.id,
        includeCountry,
        includeVoterIdentity,
      }),
    };
  }

  // XLSX workbook: Meta + Summary (+ Votes sheet up to 50k rows for synchronous export)
  const metaRows: Array<Array<string | number>> = [
    ["Field", "Value"],
    ["Question", meta.question],
    ["Code", meta.code],
    ["Type", meta.type],
    ["Status", meta.status],
    ["Total Votes", meta.totalVotes],
    ["Exported At (UTC)", meta.exportedAt],
    ["Schema Version", meta.schemaVersion],
  ];

  const summaryRows: Array<Array<string | number>> = [
    ["Option", "Votes", "Percent"],
    ...summary.map((s) => [s.option, s.count, s.percent]),
  ];

  const sheets = [
    { name: "meta", rows: metaRows },
    { name: "summary", rows: summaryRows },
  ];

  if (params.scope === "raw") {
    const rawHeader: Array<string | number> = [
      "voteId",
      "createdAt",
      "chosenOptions",
      "ranks",
      "text",
      "round",
      ...(includeCountry ? ["country"] : []),
      "voterRef",
      ...(includeVoterIdentity ? ["voterUserId", "voterName"] : []),
    ];
    const voteRows: Array<Array<string | number>> = [rawHeader];
    for await (const batch of generateExportBatches({
      pollId: poll.id,
      includeCountry,
      includeVoterIdentity,
      batchSize: 1000,
    })) {
      for (const row of batch) {
        if (voteRows.length > 50_000) break;
        voteRows.push([
          row.voteId,
          row.createdAt,
          row.options,
          row.ranks,
          row.text,
          row.round,
          ...(includeCountry ? [row.country ?? ""] : []),
          row.voterRef,
          ...(includeVoterIdentity ? [row.voterUserId ?? "", row.voterName ?? ""] : []),
        ]);
      }
      if (voteRows.length > 50_000) break;
    }
    sheets.push({ name: "votes", rows: voteRows });
  }

  const xlsxBytes = buildXlsxWorkbook(sheets);
  return {
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    filename: `${filenameBase}.xlsx`,
    body: xlsxBytes,
  };
}
