import { expect, test } from "@playwright/test";

test.describe("Feature 15 — Timed rounds & quiz mode", () => {
  test("creator starts a timed quiz round, voter sees countdown and submits, creator reveals correct answer and leaderboard", async ({
    browser,
  }) => {
    const creatorCtx = await browser.newContext();
    const voterCtx = await browser.newContext();
    const creatorPage = await creatorCtx.newPage();
    const voterPage = await voterCtx.newPage();

    try {
      const createRes = await creatorPage.request.post("/api/v1/polls", {
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": `quiz-e2e-${Date.now()}-abcdef`,
        },
        data: {
          question: "Quiz E2E: Which planet is known as the Red Planet?",
          type: "SINGLE",
          roundsMode: true,
          quizMode: true,
          roundDurationSec: 45,
          options: [
            { label: "Mars", isCorrect: true },
            { label: "Venus", isCorrect: false },
          ],
        },
      });
      expect(createRes.status()).toBe(201);
      const created = (await createRes.json()) as {
        data: { code: string; adminKey?: string };
      };
      const { code, adminKey } = created.data;

      // Creator starts round from Admin Overview console
      await creatorPage.goto(`/p/${code}/admin#key=${adminKey}`);
      await creatorPage.getByRole("button", { name: "Start round" }).click();
      await expect(creatorPage.getByRole("button", { name: "End early & reveal" })).toBeVisible();

      // Voter opens poll -> sees circular countdown timer and votes Mars
      await voterPage.goto(`/p/${code}`);
      await expect(voterPage.getByRole("timer")).toBeVisible();
      await voterPage.getByRole("radio", { name: "Mars" }).check();
      await voterPage.getByRole("button", { name: "Vote", exact: true }).click();
      await expect(voterPage.getByText("Thanks, you voted")).toBeVisible();

      // Creator ends round early & reveals -> voter sees Correct answer + Leaderboard
      await creatorPage.getByRole("button", { name: "End early & reveal" }).click();
      await expect(creatorPage.getByText("Quiz Leaderboard")).toBeVisible();

      await expect(voterPage.getByText("Correct answer: Mars")).toBeVisible();
      await expect(voterPage.getByText("Quiz Leaderboard")).toBeVisible();
    } finally {
      await creatorCtx.close();
      await voterCtx.close();
    }
  });
});
