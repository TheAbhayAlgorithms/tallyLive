export interface ContentCheckOptions {
  locale?: string;
  blockedTerms?: string[];
  blockUrls?: boolean;
  detectPii?: boolean;
}

export interface ContentCheckResult {
  ok: boolean;
  reasons: string[];
}

export interface ModerationProvider {
  checkFreeText(text: string): Promise<ContentCheckResult>;
}

export const noopModerationProvider: ModerationProvider = {
  async checkFreeText() {
    return { ok: true, reasons: [] };
  },
};

/**
 * Sample external ML moderation adapter with 800ms timeout and fail-open behavior.
 */
export function createExternalModerationProvider(
  endpointUrl: string,
  apiKey?: string,
): ModerationProvider {
  return {
    async checkFreeText(text: string): Promise<ContentCheckResult> {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 800);
      try {
        const res = await fetch(endpointUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
          },
          body: JSON.stringify({ input: text }),
          signal: controller.signal,
        });
        if (!res.ok) return { ok: true, reasons: [] };
        const json = (await res.json()) as { flagged?: boolean; categories?: string[] };
        if (json.flagged) {
          return { ok: false, reasons: json.categories ?? ["ML_FLAGGED"] };
        }
        return { ok: true, reasons: [] };
      } catch {
        // Fail-open on timeout (800ms) or network error
        return { ok: true, reasons: [] };
      } finally {
        clearTimeout(timer);
      }
    },
  };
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
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}/;

/**
 * Checks user-submitted text for profanity (with leetspeak + NFKC confusable folding),
 * creator-defined blocked terms, optional URL blocking, and optional PII (email/phone).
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

  if (options?.detectPii && (EMAIL_RE.test(text) || PHONE_RE.test(text))) {
    reasons.push("PII_DETECTED");
  }

  return {
    ok: reasons.length === 0,
    reasons,
  };
}
