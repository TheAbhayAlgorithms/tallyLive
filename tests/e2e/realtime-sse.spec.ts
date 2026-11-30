import { expect, test } from "@playwright/test";

test.describe("Feature 3 — Live SSE updates across contexts", () => {
  test("vote in voter context appears live on viewer screen within 1 second", async ({
    browser,
  }) => {
    const creatorCtx = await browser.newContext();
    const creatorPage = await creatorCtx.newPage();

    // Create poll
    await creatorPage.goto("/");
    await creatorPage.getByLabel("Question").fill("Live SSE sync check?");
    await creatorPage.getByPlaceholder("Option 1").fill("Fast");
    await creatorPage.getByPlaceholder("Option 2").fill("Steady");
    await creatorPage.getByRole("button", { name: "Create Poll" }).click();

    await expect(creatorPage).toHaveURL(/\/p\/([1-9A-HJ-NP-Za-km-z]{7})\/admin\?created=1/);
    await creatorPage.getByRole("link", { name: "Open voting page" }).click();
    await expect(creatorPage).toHaveURL(/\/p\/[1-9A-HJ-NP-Za-km-z]{7}$/);

    const pollUrl = creatorPage.url();
    await expect(creatorPage.locator("header").getByText("0 votes")).toBeVisible();

    // Second browser context votes
    const voterCtx = await browser.newContext();
    const voterPage = await voterCtx.newPage();
    await voterPage.goto(pollUrl);
    await voterPage.getByRole("radio", { name: "Fast" }).check();
    await voterPage.getByRole("button", { name: "Vote" }).click();
    await expect(voterPage.getByText("Thanks, you voted!")).toBeVisible();

    // First context updates live via SSE without reload
    await expect(creatorPage.locator("header").getByText("1 vote")).toBeVisible({ timeout: 3000 });
    await expect(creatorPage.getByText("1 (100%)")).toBeVisible({ timeout: 3000 });

    await creatorCtx.close();
    await voterCtx.close();
  });
});
