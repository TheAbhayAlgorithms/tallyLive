import { describe, expect, it, vi } from "vitest";
import { computeSuspicionScore } from "@/modules/moderation/anomaly";
import {
  checkText,
  createExternalModerationProvider,
} from "@/modules/moderation/filter";

describe("Feature 18 — Content filter & anomaly scoring", () => {
  it("detects leetspeak, confusables, blocked terms, URLs, and PII without false positives", () => {
    expect(checkText("p0rn").ok).toBe(false);
    expect(checkText("ｐｏｒｎ").ok).toBe(false);
    expect(checkText("Contact me at alice@example.com", { detectPii: true }).reasons).toContain(
      "PII_DETECTED",
    );
    expect(checkText("Call +1 415-555-0199", { detectPii: true }).reasons).toContain(
      "PII_DETECTED",
    );
    expect(checkText("Visit https://spam.example", { blockUrls: true }).reasons).toContain(
      "URL_NOT_ALLOWED",
    );
    expect(checkText("Scunthorpe classic assessor").ok).toBe(true);
  });

  it("fails open on external moderation provider error or timeout", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new Error("Network timeout"));
    const provider = createExternalModerationProvider("https://mod.example/check");
    const res = await provider.checkFreeText("hello world");
    expect(res).toEqual({ ok: true, reasons: [] });
    fetchSpy.mockRestore();
  });

  it("computes ballot-stuffing suspicion scores 0..100 for synthetic bursts", () => {
    expect(
      computeSuspicionScore({
        votesInLast10s: 2,
        sameIpUaCount: 1,
        uniqueIpHashesInWindow: 2,
      }),
    ).toBe(0);

    const botnetScore = computeSuspicionScore({
      votesInLast10s: 45,
      sameIpUaCount: 25,
      uniqueIpHashesInWindow: 3,
    });
    expect(botnetScore).toBe(100);
  });
});
