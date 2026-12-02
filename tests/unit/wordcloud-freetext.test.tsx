import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { checkText } from "@/modules/moderation/filter";
import { WordCloudView } from "@/modules/votes/components/WordCloudView";
import {
  aggregateWordCloudEntries,
  levenshteinDistance,
  normalizeWordEntry,
} from "@/modules/votes/text";
import { computeWordCloudLayout } from "@/modules/votes/word-layout";

describe("Feature 14 — Text normalisation & content filter", () => {
  it("normalizes case, whitespace, punctuation, plurals, and rejects emoji-only strings", () => {
    expect(normalizeWordEntry("  TypeScript!! ")).toEqual({
      display: "TypeScript",
      canonical: "typescript",
    });
    expect(normalizeWordEntry("   Café   Latte  ")).toEqual({
      display: "Café Latte",
      canonical: "café latte",
    });
    expect(normalizeWordEntry("Frameworks")).toEqual({
      display: "Frameworks",
      canonical: "framework",
    });
    expect(normalizeWordEntry("🚀🔥✨")).toBeNull();
    expect(normalizeWordEntry("...")).toBeNull();
  });

  it("merges near-duplicates (Levenshtein <= 1 for length > 5) and keeps most frequent spelling", () => {
    expect(levenshteinDistance("typescript", "typescritp")).toBe(2);
    expect(levenshteinDistance("typescript", "typescrpt")).toBe(1);

    const words = aggregateWordCloudEntries([
      { text: "TypeScript", normalizedText: "typescript" },
      { text: "TypeScript", normalizedText: "typescript" },
      { text: "typescrpt", normalizedText: "typescrpt" },
      { text: "React", normalizedText: "react" },
    ]);

    expect(words[0]?.text).toBe("TypeScript");
    expect(words[0]?.count).toBe(3);
    expect(words[0]?.weight).toBe(1);
    expect(words[1]?.text).toBe("React");
    expect(words[1]?.count).toBe(1);
  });

  it("detects leetspeak and fullwidth profanity while avoiding Scunthorpe false positives", () => {
    expect(checkText("p0rn").ok).toBe(false);
    expect(checkText("ｐｏｒｎ").ok).toBe(false);
    expect(checkText("This uses our blocked word", { blockedTerms: ["blocked"] }).ok).toBe(
      false,
    );

    // Legitimate words containing substrings should pass
    expect(checkText("Classic Scunthorpe assessor").ok).toBe(true);
    expect(checkText("GraphQL and Postgres").ok).toBe(true);
  });
});

describe("Feature 14 — WordCloud layout & accessible table toggle", () => {
  it("places 60 words with zero overlapping bounding rectangles", () => {
    const words = Array.from({ length: 60 }, (_, idx) => ({
      text: `Topic${idx + 1}`,
      count: 65 - idx,
    }));

    const placed = computeWordCloudLayout(words, { width: 640, height: 360 });
    expect(placed).toHaveLength(60);

    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        const a = placed[i];
        const b = placed[j];
        if (!a || !b) continue;
        const overlapsX =
          a.x - a.width / 2 < b.x + b.width / 2 &&
          a.x + a.width / 2 > b.x - b.width / 2;
        const overlapsY =
          a.y - a.height / 2 < b.y + b.height / 2 &&
          a.y + a.height / 2 > b.y - b.height / 2;
        expect(overlapsX && overlapsY).toBe(false);
      }
    }
  });

  it("renders SVG word cloud and switches to accessible Table view", () => {
    render(
      <WordCloudView
        words={[
          { text: "TypeScript", count: 12, weight: 1 },
          { text: "Rust", count: 6, weight: 0.5 },
        ]}
        totalVotes={14}
      />,
    );

    expect(screen.getByRole("img", { name: /Word cloud of 2 terms/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Table view" }));
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByText("TypeScript")).toBeInTheDocument();
    expect(screen.getByText("12")).toBeInTheDocument();
  });
});
