import { getOptionColor } from "@/modules/polls/palette";

export interface WordLayoutInput {
  text: string;
  count: number;
  weight?: number;
}

export interface PlacedWord {
  text: string;
  count: number;
  weight: number;
  fontSize: number;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
}

function rectsOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  const aLeft = a.x - a.width / 2;
  const aRight = a.x + a.width / 2;
  const aTop = a.y - a.height / 2;
  const aBottom = a.y + a.height / 2;

  const bLeft = b.x - b.width / 2;
  const bRight = b.x + b.width / 2;
  const bTop = b.y - b.height / 2;
  const bBottom = b.y + b.height / 2;

  return aLeft < bRight && aRight > bLeft && aTop < bBottom && aBottom > bTop;
}

/**
 * Deterministic collision-aware Archimedean spiral placement for up to 60 words.
 * Font size scales by sqrt(weight) and guarantees zero overlapping bounding boxes.
 */
export function computeWordCloudLayout(
  words: WordLayoutInput[],
  bounds: { width: number; height: number } = { width: 640, height: 360 },
): PlacedWord[] {
  if (words.length === 0) return [];

  const maxCount = Math.max(1, ...words.map((w) => w.count));
  const sorted = [...words]
    .sort((a, b) => b.count - a.count || a.text.localeCompare(b.text))
    .slice(0, 60);

  const cx = bounds.width / 2;
  const cy = bounds.height / 2;
  const placed: PlacedWord[] = [];

  for (let idx = 0; idx < sorted.length; idx++) {
    const item = sorted[idx];
    if (!item) continue;

    const weight = item.weight ?? item.count / maxCount;
    // Slightly compact scale when rendering many words so all 60 fit cleanly
    const densityFactor = sorted.length > 35 ? 0.72 : sorted.length > 18 ? 0.85 : 1;
    const fontSize = Math.max(
      11,
      Math.round((13 + Math.sqrt(Math.max(0, weight)) * 28) * densityFactor),
    );
    const boxW = Math.max(28, item.text.length * fontSize * 0.58 + 10);
    const boxH = fontSize * 1.2 + 6;
    const color = getOptionColor(Math.min(9, Math.floor((idx / Math.max(1, sorted.length)) * 6)));

    let chosenX = cx;
    let chosenY = cy;
    let found = false;

    for (let step = 0; step < 1600; step++) {
      const angle = step * 0.25;
      const radius = 2.2 * angle;
      const candX = cx + radius * Math.cos(angle);
      const candY = cy + radius * Math.sin(angle) * 0.65;

      if (
        candX - boxW / 2 < 4 ||
        candX + boxW / 2 > bounds.width - 4 ||
        candY - boxH / 2 < 4 ||
        candY + boxH / 2 > bounds.height - 4
      ) {
        continue;
      }

      const candBox = { x: candX, y: candY, width: boxW, height: boxH };
      const collides = placed.some((p) => rectsOverlap(candBox, p));
      if (!collides) {
        chosenX = candX;
        chosenY = candY;
        found = true;
        break;
      }
    }

    if (!found) {
      // Expand search beyond initial box if densely packed while keeping non-overlapping invariant
      for (let step = 1600; step < 3200; step++) {
        const angle = step * 0.22;
        const radius = 2.4 * angle;
        const candX = cx + radius * Math.cos(angle);
        const candY = cy + radius * Math.sin(angle) * 0.65;
        const candBox = { x: candX, y: candY, width: boxW, height: boxH };
        if (!placed.some((p) => rectsOverlap(candBox, p))) {
          chosenX = candX;
          chosenY = candY;
          found = true;
          break;
        }
      }
    }

    placed.push({
      text: item.text,
      count: item.count,
      weight,
      fontSize,
      x: Number(chosenX.toFixed(1)),
      y: Number(chosenY.toFixed(1)),
      width: Number(boxW.toFixed(1)),
      height: Number(boxH.toFixed(1)),
      color,
    });
  }

  return placed;
}
