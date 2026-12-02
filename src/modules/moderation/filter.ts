export interface ContentCheckOptions {
  locale?: string;
  blockedTerms?: string[];
  blockUrls?: boolean;
}

export interface ContentCheckResult {
  ok: boolean;
  reasons: string[];
}

// Maintained baseline profanity / abuse tokens checked on word boundaries after skeleton folding
const PROFANITY_TOKENS = [
  "fuck",
  "shit",
  "bitch",
  "asshole",
  "bastard",
  "cunt",
  "dickhead",
  "motherfucker",
  "porn",
  "nigger",
  "faggot",
  "slut",
  "whore",
];

const LEET_MAP: Record<string, string> = {
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "@": "a",
  $: "s",
  "!": "i",
};

function foldSkeleton(input: string): string {
  // NFKC converts fullwidth Latin (e.g., ｐ０ｒｎ) to ASCII equivalents
  const nfkc = input
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .toLowerCase();

  let mapped = "";
  for (const ch of nfkc) {
    mapped += LEET_MAP[ch] ?? ch;
  }

  // Collapse 3+ repeated characters (e.g. pooooorn -> porn) while keeping valid doubles
  return mapped.replace(/(.)\1{2,}/g, "$1");
}

const URL_RE = /(?:https?:\/\/|www\.)\S+/i;

/**
 * Checks user-submitted text for profanity (with leetspeak + NFKC confusable folding),
 * creator-defined blocked terms, and optional URL blocking.
 * Never echoes matched terms in reasons.
 */
export function checkText(
  text: string,
  options?: ContentCheckOptions,
): ContentCheckResult {
  const reasons: string[] = [];
  const skeleton = foldSkeleton(text);
  const words = skeleton.split(/[^a-z0-9]+/).filter(Boolean);
  const wordSet = new Set(words);

  for (const token of PROFANITY_TOKENS) {
    if (wordSet.has(token)) {
      reasons.push("PROFANITY");
      break;
    }
  }

  if (options?.blockedTerms && options.blockedTerms.length > 0) {
    const normalizedLower = text.normalize("NFKC").toLowerCase();
    for (const rawTerm of options.blockedTerms) {
      const term = rawTerm.normalize("NFKC").trim().toLowerCase();
      if (!term) continue;
      if (normalizedLower.includes(term) || skeleton.includes(foldSkeleton(term))) {
        reasons.push("BLOCKED_TERM");
        break;
      }
    }
  }

  if (options?.blockUrls && URL_RE.test(text)) {
    reasons.push("URL_NOT_ALLOWED");
  }

  return {
    ok: reasons.length === 0,
    reasons,
  };
}
