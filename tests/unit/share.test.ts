import { describe, expect, it } from "vitest";
import { BASE58_ALPHABET, generatePollCode, isBlockedCode } from "@/lib/ids/code";
import { extractPollCode } from "@/modules/share/components/JoinCodeForm";
import { contrastRatio, resolveQrColors } from "@/modules/share/contrast";

describe("Feature 6 — code generator, contrast, and join code parser", () => {
  it("generates well-distributed 7-char base58 codes without blocked words", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const code = generatePollCode();
      expect(code).toHaveLength(7);
      for (const ch of code) {
        expect(BASE58_ALPHABET).toContain(ch);
      }
      expect(isBlockedCode(code)).toBe(false);
      seen.add(code);
    }
    expect(seen.size).toBe(200);
  });

  it("validates QR fg/bg contrast >= 4.5 and falls back to black on white", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 0);

    expect(resolveQrColors("#1e1b4b", "#ffffff")).toEqual({
      fg: "#1e1b4b",
      bg: "#ffffff",
      fellBack: false,
    });

    // Low contrast falls back
    expect(resolveQrColors("#cccccc", "#ffffff")).toEqual({
      fg: "#000000",
      bg: "#ffffff",
      fellBack: true,
    });

    // Invalid hex falls back
    expect(resolveQrColors("not-hex", "#ffffff")).toEqual({
      fg: "#000000",
      bg: "#ffffff",
      fellBack: true,
    });
  });

  it("extracts poll code from raw codes with spaces and pasted URLs", () => {
    expect(extractPollCode("  7Kp9 mQx  ")).toBe("7Kp9mQx");
    expect(extractPollCode("https://pollpulse.app/p/7Kp9mQx")).toBe("7Kp9mQx");
    expect(extractPollCode("http://localhost:3000/7Kp9mQx")).toBe("7Kp9mQx");
  });
});
