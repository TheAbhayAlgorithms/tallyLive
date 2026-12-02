export interface NormalizeOptions {
  locale?: string;
  foldPlurals?: boolean;
}

const EMOJI_OR_PUNCT_ONLY_RE =
  /^[\p{Emoji_Presentation}\p{Extended_Pictographic}\p{P}\p{S}\p{Z}\uFE0F\u200D]+$/u;

const EDGE_PUNCT_RE = /^[\p{P}\p{S}\s]+|[\p{P}\p{S}\s]+$/gu;

/**
 * Simple English singular/plural folding for word-cloud aggregation.
 */
export function foldEnglishPlural(word: string): string {
  if (word.length <= 3) return word;
  // Don't fold words with spaces (multi-word phrases keep last word or as-is)
  if (word.includes(" ")) {
    const parts = word.split(" ");
    const last = parts[parts.length - 1];
    if (!last) return word;
    parts[parts.length - 1] = foldEnglishPlural(last);
    return parts.join(" ");
  }
  if (word.endsWith("ies") && word.length > 4) {
    return `${word.slice(0, -3)}y`;
  }
  if (/(?:ches|shes|xes|zes|ses)$/.test(word) && word.length > 4) {
    return word.slice(0, -2);
  }
  if (
    word.endsWith("s") &&
    !word.endsWith("ss") &&
    !word.endsWith("us") &&
    !word.endsWith("is") &&
    word.length > 3
  ) {
    return word.slice(0, -1);
  }
  return word;
}

/**
 * Normalizes a word-cloud entry into a canonical form for grouping:
 * NFKC, collapse whitespace, trim, strip leading/trailing punctuation,
 * reject emoji-only strings, locale-aware lowercase, and optional plural folding.
 */
export function normalizeWordEntry(
  raw: string,
  options?: NormalizeOptions,
): { display: string; canonical: string } | null {
  const nfkc = raw.normalize("NFKC").replace(/\s+/g, " ").trim();
  if (!nfkc || EMOJI_OR_PUNCT_ONLY_RE.test(nfkc)) {
    return null;
  }

  const stripped = nfkc.replace(EDGE_PUNCT_RE, "").replace(/\s+/g, " ").trim();
  if (!stripped || EMOJI_OR_PUNCT_ONLY_RE.test(stripped)) {
    return null;
  }

  const locale = options?.locale ?? "en-US";
  const lower = stripped.toLocaleLowerCase(locale);
  const canonical =
    options?.foldPlurals === false ? lower : foldEnglishPlural(lower);

  if (!canonical) return null;
  return { display: stripped, canonical };
}

export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);

  for (let j = 0; j <= b.length; j++) {
    prev[j] = j;
  }

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    const chA = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      const chB = b.charCodeAt(j - 1);
      const cost = chA === chB ? 0 : 1;
      const del = (prev[j] ?? 0) + 1;
      const ins = (curr[j - 1] ?? 0) + 1;
      const sub = (prev[j - 1] ?? 0) + cost;
      curr[j] = Math.min(del, ins, sub);
    }
    for (let j = 0; j <= b.length; j++) {
      prev[j] = curr[j] ?? 0;
    }
  }

  return prev[b.length] ?? 0;
}

/**
 * Maps near-duplicates (Levenshtein distance <= 1 for words longer than 5 chars)
 * to an existing canonical form so minor typos merge cleanly.
 */
export function findNearDuplicateCanonical(
  canonical: string,
  existingCanonicals: Iterable<string>,
): string {
  if (canonical.length <= 5) return canonical;
  for (const candidate of existingCanonicals) {
    if (candidate.length <= 5) continue;
    if (Math.abs(candidate.length - canonical.length) > 1) continue;
    if (levenshteinDistance(canonical, candidate) <= 1) {
      return candidate;
    }
  }
  return canonical;
}

export interface AggregatedWord {
  text: string;
  count: number;
  weight: number;
}

/**
 * Aggregates raw word-cloud VoteChoice rows into top 60 weighted words,
 * picking the most frequent original spelling for display.
 */
export function aggregateWordCloudEntries(
  rows: Array<{ text: string | null; normalizedText: string | null }>,
  limit: number = 60,
): AggregatedWord[] {
  const groups = new Map<
    string,
    { total: number; spellings: Map<string, number> }
  >();

  for (const row of rows) {
    const rawText = row.text?.trim();
    if (!rawText) continue;

    const baseCanonical =
      row.normalizedText ?? normalizeWordEntry(rawText)?.canonical;
    if (!baseCanonical) continue;

    const canonical = findNearDuplicateCanonical(baseCanonical, groups.keys());
    let group = groups.get(canonical);
    if (!group) {
      group = { total: 0, spellings: new Map<string, number>() };
      groups.set(canonical, group);
    }
    group.total += 1;
    group.spellings.set(rawText, (group.spellings.get(rawText) ?? 0) + 1);
  }

  const sorted = Array.from(groups.values())
    .map((group) => {
      let bestText = "";
      let bestCount = -1;
      for (const [spelling, cnt] of group.spellings.entries()) {
        if (cnt > bestCount) {
          bestCount = cnt;
          bestText = spelling;
        }
      }
      return { text: bestText, count: group.total };
    })
    .sort((a, b) => b.count - a.count || a.text.localeCompare(b.text))
    .slice(0, limit);

  const maxCount = sorted[0]?.count ?? 0;
  return sorted.map((item) => ({
    text: item.text,
    count: item.count,
    weight: maxCount > 0 ? Number((item.count / maxCount).toFixed(4)) : 0,
  }));
}
