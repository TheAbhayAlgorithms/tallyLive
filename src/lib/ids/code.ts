import crypto from "crypto";

export const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const CODE_LENGTH = 7;

const BLOCKED_SUBSTRINGS = [
  "fuck",
  "shit",
  "cunt",
  "bitch",
  "dick",
  "cock",
  "pussy",
  "whore",
  "slut",
  "nigg",
  "fagg",
  "porn",
  "rape",
  "nazi",
];

export function isBlockedCode(code: string): boolean {
  const lower = code.toLowerCase();
  return BLOCKED_SUBSTRINGS.some((term) => lower.includes(term));
}

export function generatePollCode(): string {
  for (let attempt = 0; attempt < 20; attempt++) {
    const bytes = crypto.randomBytes(CODE_LENGTH);
    let code = "";
    for (let i = 0; i < CODE_LENGTH; i++) {
      const byte = bytes[i] ?? 0;
      const char = BASE58_ALPHABET[byte % BASE58_ALPHABET.length] ?? "1";
      code += char;
    }
    if (!isBlockedCode(code)) {
      return code;
    }
  }
  throw new Error("Failed to generate a clean poll code");
}
