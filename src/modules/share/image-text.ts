/**
 * Sanitizes text for SVG and Satori ImageResponse rendering:
 * - Strips ASCII control chars, zero-width joiners (\u200D), and variation selectors (\uFE0E/\uFE0F)
 * - Removes supplementary-plane / pictographic emoji sequences that render as missing-glyph boxes
 * - Preserves Latin, Unicode accented, CJK, and RTL scripts intact
 * - Caps length cleanly with an ellipsis
 */
export function sanitizeImageText(
  raw: string,
  maxChars = 140,
  fallback = "Live Poll",
): string {
  const withoutControls = raw
    .normalize("NFKC")
    // Strip zero-width chars, joiners, directional isolates that cause tofu boxes, variation selectors
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200D\uFE0E\uFE0F\uFEFF\u2060]/g, "")
    // Strip Extended Pictographic & Skin-Tone modifiers that bundled text fonts lack
    .replace(/[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();

  if (withoutControls.length === 0) {
    return fallback;
  }

  if (withoutControls.length <= maxChars) {
    return withoutControls;
  }

  return `${withoutControls.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

export function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const RTL_PATTERN = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;

export function isRtlText(text: string): boolean {
  return RTL_PATTERN.test(text);
}

export function autoQuestionFontSize(text: string, basePx = 52): number {
  const len = text.length;
  if (len <= 42) return basePx;
  if (len <= 85) return Math.round(basePx * 0.82);
  if (len <= 140) return Math.round(basePx * 0.68);
  return Math.round(basePx * 0.56);
}

export function wrapLines(
  text: string,
  maxCharsPerLine: number,
  maxLines: number,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];

  const lines: string[] = [];
  let current = "";

  for (let i = 0; i < words.length; i++) {
    const word = words[i] ?? "";
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
      continue;
    }

    if (current) {
      if (lines.length === maxLines - 1) {
        lines.push(`${current.slice(0, Math.max(1, maxCharsPerLine - 1)).trimEnd()}…`);
        return lines;
      }
      lines.push(current);
      current = "";
    }

    if (word.length > maxCharsPerLine) {
      const sliced = `${word.slice(0, Math.max(1, maxCharsPerLine - 1))}…`;
      if (lines.length === maxLines - 1) {
        lines.push(sliced);
        return lines;
      }
      lines.push(sliced);
    } else {
      current = word;
    }
  }

  if (current) {
    if (lines.length >= maxLines) {
      const last = lines[maxLines - 1] ?? "";
      lines[maxLines - 1] = `${last.slice(0, Math.max(1, maxCharsPerLine - 1)).trimEnd()}…`;
    } else {
      lines.push(current);
    }
  }

  return lines.slice(0, maxLines);
}
