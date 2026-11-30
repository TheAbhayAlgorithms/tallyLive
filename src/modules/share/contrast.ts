const HEX_COLOR_RE = /^#([0-9a-fA-F]{6})$/;

function linearizeChannel(channel8Bit: number): number {
  const srgb = channel8Bit / 255;
  return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(hex: string): number {
  const match = HEX_COLOR_RE.exec(hex);
  if (!match?.[1]) return 0;
  const raw = match[1];
  const r = parseInt(raw.slice(0, 2), 16);
  const g = parseInt(raw.slice(2, 4), 16);
  const b = parseInt(raw.slice(4, 6), 16);
  return (
    0.2126 * linearizeChannel(r) +
    0.7152 * linearizeChannel(g) +
    0.0722 * linearizeChannel(b)
  );
}

export function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function resolveQrColors(
  fg?: string,
  bg?: string,
): { fg: string; bg: string; fellBack: boolean } {
  const normalizedFg = fg ? (fg.startsWith("#") ? fg : `#${fg}`) : "#000000";
  const normalizedBg = bg ? (bg.startsWith("#") ? bg : `#${bg}`) : "#ffffff";

  if (!HEX_COLOR_RE.test(normalizedFg) || !HEX_COLOR_RE.test(normalizedBg)) {
    return { fg: "#000000", bg: "#ffffff", fellBack: true };
  }

  if (contrastRatio(normalizedFg, normalizedBg) < 4.5) {
    return { fg: "#000000", bg: "#ffffff", fellBack: true };
  }

  return { fg: normalizedFg, bg: normalizedBg, fellBack: false };
}
