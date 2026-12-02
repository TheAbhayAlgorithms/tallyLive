import { describe, expect, it } from "vitest";
import { CARD_DIMENSIONS, renderResultCardSvg } from "@/modules/share/card";
import {
  autoQuestionFontSize,
  escapeXml,
  isRtlText,
  sanitizeImageText,
  wrapLines,
} from "@/modules/share/image-text";

describe("Feature 12 — Image text safety, RTL support, and SVG card rendering", () => {
  it("strips emoji ZWJ sequences cleanly and falls back when string has only emojis", () => {
    expect(sanitizeImageText("👨🏽‍💻 Engineering 🚀 Sync 👨‍👩‍👧‍👦")).toBe("Engineering Sync");
    expect(sanitizeImageText("👨‍👩‍👧‍👦🔥✨")).toBe("Live Poll");
    expect(sanitizeImageText("Short title", 5)).toBe("Shor…");
  });

  it("handles XML escaping, auto-shrinking font sizes, and max-3-line wrapping", () => {
    expect(escapeXml(`<script>"a & b"</script>`)).toBe(
      "&lt;script&gt;&quot;a &amp; b&quot;&lt;/script&gt;",
    );

    const shortQ = "Lunch today?";
    const longQ =
      "Which architectural proposal should our platform engineering team prioritize for Q3 distributed caching, observability, and multi-region failover across all production workloads?";
    expect(autoQuestionFontSize(longQ, 54)).toBeLessThan(autoQuestionFontSize(shortQ, 54));

    const lines = wrapLines(longQ, 32, 3);
    expect(lines).toHaveLength(3);
    expect(lines[2]?.endsWith("…")).toBe(true);
    for (const line of lines) {
      expect(line.length).toBeLessThanOrEqual(32);
    }
  });

  it("detects RTL text and renders valid SVG cards at all ratios", () => {
    const rtlQuestion = "ما هو أفضل وقت للاجتماع؟";
    expect(isRtlText(rtlQuestion)).toBe(true);
    expect(isRtlText("English question?")).toBe(false);

    for (const ratio of ["1:1", "9:16", "16:9"] as const) {
      const dims = CARD_DIMENSIONS[ratio];
      const svg = renderResultCardSvg(
        {
          code: "7Kp9mQx",
          question: `${rtlQuestion} <unsafe>`,
          status: "CLOSED",
          totalVotes: 42,
          dateIso: "2026-12-02T10:00:00.000Z",
          options: [
            { label: "Morning ☀️", count: 30, percent: 71 },
            { label: "Afternoon", count: 12, percent: 29 },
          ],
        },
        ratio,
      );

      expect(svg).toContain(`width="${dims.width}"`);
      expect(svg).toContain(`height="${dims.height}"`);
      expect(svg).toContain('text-anchor="end"');
      expect(svg).toContain("&lt;unsafe&gt;");
      expect(svg).not.toContain("<unsafe>");
      expect(svg).toContain("42 total votes");
    }
  });
});
