export interface CountableOption {
  id: string;
  count: number;
}

/**
 * Largest-remainder (Hamilton) method so integer percentages always sum to 100
 * when total > 0, and all equal 0 when total === 0.
 */
export function computeLargestRemainderPercentages(
  options: CountableOption[],
): Map<string, number> {
  const result = new Map<string, number>();
  const total = options.reduce((sum, opt) => sum + Math.max(0, opt.count), 0);

  if (total === 0 || options.length === 0) {
    for (const opt of options) {
      result.set(opt.id, 0);
    }
    return result;
  }

  const shares = options.map((opt, index) => {
    const exact = (Math.max(0, opt.count) / total) * 100;
    const floor = Math.floor(exact);
    return {
      id: opt.id,
      index,
      floor,
      remainder: exact - floor,
    };
  });

  const floorSum = shares.reduce((sum, item) => sum + item.floor, 0);
  let remaining = 100 - floorSum;

  const byRemainder = [...shares].sort((a, b) => {
    if (b.remainder !== a.remainder) return b.remainder - a.remainder;
    return a.index - b.index;
  });

  for (const item of byRemainder) {
    if (remaining <= 0) break;
    item.floor += 1;
    remaining -= 1;
  }

  for (const item of shares) {
    result.set(item.id, item.floor);
  }

  return result;
}
