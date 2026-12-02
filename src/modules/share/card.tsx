import { ImageResponse } from "next/og";
import type { PollStatus } from "@prisma/client";
import { loadInterFonts } from "./fonts";
import {
  autoQuestionFontSize,
  escapeXml,
  isRtlText,
  sanitizeImageText,
  wrapLines,
} from "./image-text";

export type CardRatio = "1:1" | "9:16" | "16:9";

export const CARD_DIMENSIONS: Record<CardRatio, { width: number; height: number }> = {
  "1:1": { width: 1080, height: 1080 },
  "9:16": { width: 1080, height: 1920 },
  "16:9": { width: 1200, height: 675 },
};

export interface ImagePollOption {
  id: string;
  label: string;
  count: number | null;
  percent: number | null;
  color?: string | null;
}

export interface OgPollInput {
  code: string;
  question: string;
  status: PollStatus;
  optionCount: number;
  totalVotes: number | null;
  canShowResults: boolean;
  topOptions: ImagePollOption[];
}

export interface CardPollInput {
  code: string;
  question: string;
  status: PollStatus;
  totalVotes: number;
  dateIso: string;
  options: Array<{
    label: string;
    count: number;
    percent: number;
    color?: string | null;
  }>;
}

const DEFAULT_BAR_COLORS = ["#4338ca", "#0284c7", "#059669", "#d97706", "#db2777"];

function statusLabel(status: PollStatus): string {
  if (status === "CLOSED") return "Closed";
  if (status === "DRAFT") return "Opening soon";
  return "Live";
}

export function renderResultCardSvg(input: CardPollInput, ratio: CardRatio = "16:9"): string {
  const { width, height } = CARD_DIMENSIONS[ratio];
  const safeQuestion = sanitizeImageText(input.question, 160, "Poll Results");
  const rtl = isRtlText(safeQuestion);
  const paddingX = Math.round(width * 0.075);
  const contentWidth = width - paddingX * 2;

  const baseQuestionSize = ratio === "9:16" ? 56 : ratio === "1:1" ? 50 : 42;
  const qFontSize = autoQuestionFontSize(safeQuestion, baseQuestionSize);
  const charsPerLine = Math.max(18, Math.floor(contentWidth / (qFontSize * 0.52)));
  const lines = wrapLines(safeQuestion, charsPerLine, 3);

  const lineHeight = Math.round(qFontSize * 1.25);
  const headerY = Math.round(height * 0.09);
  const questionStartY = headerY + Math.round(height * 0.09);
  const barsStartY = questionStartY + lines.length * lineHeight + Math.round(height * 0.06);

  const maxRows = ratio === "9:16" ? 6 : 5;
  const shownOptions = input.options.slice(0, maxRows);
  const rowGap = ratio === "16:9" ? 56 : ratio === "1:1" ? 84 : 108;

  const barRowsSvg = shownOptions
    .map((opt, idx) => {
      const y = barsStartY + idx * rowGap;
      const label = sanitizeImageText(opt.label, 42, `Option ${idx + 1}`);
      const pct = Math.min(100, Math.max(0, Math.round(opt.percent * 10) / 10));
      const fillWidth = Math.max(0, Math.round((contentWidth * pct) / 100));
      const barColor = opt.color ?? DEFAULT_BAR_COLORS[idx % DEFAULT_BAR_COLORS.length] ?? "#4338ca";
      const labelSize = ratio === "16:9" ? 22 : 28;
      const barHeight = ratio === "16:9" ? 16 : 22;

      return `
        <g>
          <text x="${paddingX}" y="${y}" font-family="Inter, system-ui, sans-serif" font-size="${labelSize}" font-weight="600" fill="#0f172a">${escapeXml(label)}</text>
          <text x="${width - paddingX}" y="${y}" text-anchor="end" font-family="Inter, system-ui, sans-serif" font-size="${labelSize}" font-weight="600" fill="#334155">${opt.count} (${pct}%)</text>
          <rect x="${paddingX}" y="${y + 12}" width="${contentWidth}" height="${barHeight}" rx="${barHeight / 2}" fill="#e2e8f0" />
          ${
            fillWidth > 0
              ? `<rect x="${paddingX}" y="${y + 12}" width="${fillWidth}" height="${barHeight}" rx="${barHeight / 2}" fill="${escapeXml(barColor)}" />`
              : ""
          }
        </g>`;
    })
    .join("\n");

  const formattedDate = input.dateIso.slice(0, 10);
  const footerY = height - Math.round(height * 0.07);
  const footerSize = ratio === "16:9" ? 20 : 24;

  const questionTextSvg = lines
    .map((line, i) => {
      const anchor = rtl ? 'text-anchor="end"' : "";
      const xPos = rtl ? width - paddingX : paddingX;
      return `<text x="${xPos}" y="${questionStartY + i * lineHeight}" ${anchor} font-family="Inter, system-ui, sans-serif" font-size="${qFontSize}" font-weight="700" fill="#0f172a">${escapeXml(line)}</text>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#f8fafc" />
  <rect x="24" y="24" width="${width - 48}" height="${height - 48}" rx="28" fill="#ffffff" stroke="#e2e8f0" stroke-width="2" />
  <g>
    <rect x="${paddingX}" y="${headerY - 28}" width="40" height="40" rx="10" fill="#4338ca" />
    <rect x="${paddingX + 9}" y="${headerY - 11}" width="6" height="14" rx="2" fill="#ffffff" />
    <rect x="${paddingX + 17}" y="${headerY - 19}" width="6" height="22" rx="2" fill="#ffffff" />
    <rect x="${paddingX + 25}" y="${headerY - 14}" width="6" height="17" rx="2" fill="#ffffff" />
    <text x="${paddingX + 52}" y="${headerY}" font-family="Inter, system-ui, sans-serif" font-size="28" font-weight="700" fill="#0f172a">PollPulse</text>
    <text x="${width - paddingX}" y="${headerY}" text-anchor="end" font-family="Inter, system-ui, sans-serif" font-size="22" font-weight="600" fill="#4338ca">${escapeXml(statusLabel(input.status))}</text>
  </g>
  ${questionTextSvg}
  ${barRowsSvg}
  <text x="${paddingX}" y="${footerY}" font-family="Inter, system-ui, sans-serif" font-size="${footerSize}" font-weight="600" fill="#475569">${input.totalVotes} total votes · ${escapeXml(formattedDate)}</text>
  <text x="${width - paddingX}" y="${footerY}" text-anchor="end" font-family="Inter, system-ui, sans-serif" font-size="${footerSize}" font-weight="600" fill="#64748b">/${escapeXml(input.code)}</text>
</svg>`;
}

export async function renderOgImageResponse(
  poll: OgPollInput,
  headers?: Record<string, string>,
): Promise<ImageResponse> {
  const fonts = await loadInterFonts();
  const safeQuestion = sanitizeImageText(poll.question, 140, "Vote in this live poll");
  const rtl = isRtlText(safeQuestion);
  const qFontSize = autoQuestionFontSize(safeQuestion, 54);
  const pill = statusLabel(poll.status);

  try {
    return new ImageResponse(
      (
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            backgroundColor: "#f8fafc",
            padding: "48px 56px",
            fontFamily: "Inter",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
              <div
                style={{
                  width: "44px",
                  height: "44px",
                  borderRadius: "12px",
                  backgroundColor: "#4338ca",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#ffffff",
                  fontSize: "24px",
                  fontWeight: 600,
                }}
              >
                P
              </div>
              <span style={{ fontSize: "28px", fontWeight: 600, color: "#0f172a" }}>
                PollPulse
              </span>
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "12px",
              }}
            >
              <span
                style={{
                  backgroundColor: poll.status === "CLOSED" ? "#e2e8f0" : "#d1fae5",
                  color: poll.status === "CLOSED" ? "#1e293b" : "#065f46",
                  padding: "8px 18px",
                  borderRadius: "999px",
                  fontSize: "20px",
                  fontWeight: 600,
                }}
              >
                {pill}
              </span>
              <span
                style={{
                  backgroundColor: "#eef2ff",
                  color: "#3730a3",
                  padding: "8px 18px",
                  borderRadius: "999px",
                  fontSize: "20px",
                  fontWeight: 600,
                }}
              >
                {poll.optionCount} options
              </span>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "24px",
              flex: 1,
              justifyContent: "center",
            }}
          >
            <div
              dir={rtl ? "rtl" : "ltr"}
              style={{
                fontSize: `${qFontSize}px`,
                fontWeight: 600,
                color: "#0f172a",
                lineHeight: 1.2,
                maxHeight: `${Math.round(qFontSize * 1.2 * 3)}px`,
                overflow: "hidden",
              }}
            >
              {safeQuestion}
            </div>

            {poll.canShowResults ? (
              <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                {poll.topOptions.slice(0, 3).map((opt, idx) => {
                  const pct = Math.min(100, Math.max(0, Math.round((opt.percent ?? 0) * 10) / 10));
                  const barColor =
                    opt.color ?? DEFAULT_BAR_COLORS[idx % DEFAULT_BAR_COLORS.length] ?? "#4338ca";
                  return (
                    <div
                      key={opt.id}
                      style={{ display: "flex", flexDirection: "column", gap: "6px" }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          fontSize: "20px",
                          fontWeight: 600,
                          color: "#334155",
                        }}
                      >
                        <span>{sanitizeImageText(opt.label, 48, `Option ${idx + 1}`)}</span>
                        <span>{pct}%</span>
                      </div>
                      <div
                        style={{
                          width: "100%",
                          height: "14px",
                          backgroundColor: "#e2e8f0",
                          borderRadius: "999px",
                          display: "flex",
                          overflow: "hidden",
                        }}
                      >
                        <div
                          style={{
                            width: `${pct}%`,
                            height: "100%",
                            backgroundColor: barColor,
                            borderRadius: "999px",
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  backgroundColor: "#ffffff",
                  border: "2px solid #cbd5e1",
                  borderRadius: "18px",
                  padding: "20px 26px",
                  fontSize: "24px",
                  fontWeight: 600,
                  color: "#4338ca",
                }}
              >
                Vote now — live results are hidden while voting is underway
              </div>
            )}
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              fontSize: "20px",
              color: "#64748b",
              fontWeight: 600,
            }}
          >
            <span>
              {poll.canShowResults && poll.totalVotes !== null
                ? `${poll.totalVotes} votes recorded`
                : "Tap link to cast your vote"}
            </span>
            <span>/p/{poll.code}</span>
          </div>
        </div>
      ),
      {
        width: 1200,
        height: 630,
        headers,
        fonts: [
          { name: "Inter", data: fonts.regular, weight: 400, style: "normal" },
          { name: "Inter", data: fonts.semiBold, weight: 600, style: "normal" },
        ],
      },
    );
  } catch {
    return new ImageResponse(
      (
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            alignItems: "center",
            backgroundColor: "#4338ca",
            color: "#ffffff",
            fontFamily: "Inter",
            fontSize: "48px",
            fontWeight: 600,
          }}
        >
          PollPulse — Live Poll
        </div>
      ),
      {
        width: 1200,
        height: 630,
        headers,
        fonts: [{ name: "Inter", data: fonts.semiBold, weight: 600, style: "normal" }],
      },
    );
  }
}

export async function renderResultCardPngResponse(
  poll: CardPollInput,
  ratio: CardRatio = "16:9",
  headers?: Record<string, string>,
): Promise<ImageResponse> {
  const { width, height } = CARD_DIMENSIONS[ratio];
  const fonts = await loadInterFonts();
  const safeQuestion = sanitizeImageText(poll.question, 160, "Poll Results");
  const rtl = isRtlText(safeQuestion);
  const baseSize = ratio === "9:16" ? 56 : ratio === "1:1" ? 48 : 40;
  const qFontSize = autoQuestionFontSize(safeQuestion, baseSize);
  const shown = poll.options.slice(0, ratio === "9:16" ? 6 : 5);
  const formattedDate = poll.dateIso.slice(0, 10);

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#f8fafc",
          padding: `${Math.round(height * 0.065)}px ${Math.round(width * 0.07)}px`,
          fontFamily: "Inter",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontSize: "28px", fontWeight: 600, color: "#0f172a" }}>PollPulse</span>
          <span style={{ fontSize: "22px", fontWeight: 600, color: "#4338ca" }}>
            {statusLabel(poll.status)}
          </span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
          <div
            dir={rtl ? "rtl" : "ltr"}
            style={{
              fontSize: `${qFontSize}px`,
              fontWeight: 600,
              color: "#0f172a",
              lineHeight: 1.2,
              maxHeight: `${Math.round(qFontSize * 1.2 * 3)}px`,
              overflow: "hidden",
            }}
          >
            {safeQuestion}
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            {shown.map((opt, idx) => {
              const pct = Math.min(100, Math.max(0, Math.round(opt.percent * 10) / 10));
              const color =
                opt.color ?? DEFAULT_BAR_COLORS[idx % DEFAULT_BAR_COLORS.length] ?? "#4338ca";
              return (
                <div key={idx} style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: ratio === "16:9" ? "22px" : "28px",
                      fontWeight: 600,
                      color: "#1e293b",
                    }}
                  >
                    <span>{sanitizeImageText(opt.label, 42, `Option ${idx + 1}`)}</span>
                    <span>
                      {opt.count} ({pct}%)
                    </span>
                  </div>
                  <div
                    style={{
                      width: "100%",
                      height: ratio === "16:9" ? "16px" : "22px",
                      backgroundColor: "#e2e8f0",
                      borderRadius: "999px",
                      display: "flex",
                    }}
                  >
                    <div
                      style={{
                        width: `${pct}%`,
                        height: "100%",
                        backgroundColor: color,
                        borderRadius: "999px",
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            fontSize: ratio === "16:9" ? "20px" : "24px",
            fontWeight: 600,
            color: "#475569",
          }}
        >
          <span>
            {poll.totalVotes} total votes · {formattedDate}
          </span>
          <span>/p/{poll.code}</span>
        </div>
      </div>
    ),
    {
      width,
      height,
      headers,
      fonts: [
        { name: "Inter", data: fonts.regular, weight: 400, style: "normal" },
        { name: "Inter", data: fonts.semiBold, weight: 600, style: "normal" },
      ],
    },
  );
}
