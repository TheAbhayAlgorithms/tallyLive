import { expect, test } from "@playwright/test";

test.describe("Feature 9 — Login-required poll flow", () => {
  test("blocks unauthenticated voter, signs in at /sign-in, returns to poll, and votes", async ({
    browser,
  }) => {
    const creatorCtx = await browser.newContext();
    const creatorPage = await creatorCtx.newPage();

    // 1. Creator signs in and creates a login-required poll
    await creatorPage.goto("/sign-in");
    await creatorPage.getByLabel("Email").fill(`creator-${Date.now()}@example.com`);
    await creatorPage.getByRole("button", { name: "Continue with Email" }).click();
    await expect(creatorPage).toHaveURL(/\/$/);

    await creatorPage.getByLabel("Question").fill("Company all-hands topic?");
    await creatorPage.getByPlaceholder("Option 1").fill("Roadmap");
    await creatorPage.getByPlaceholder("Option 2").fill("Hiring");
    await creatorPage.getByRole("button", { name: /Advanced settings/ }).click();
    await creatorPage.getByLabel("Require sign-in to vote").check();
    await creatorPage.getByRole("button", { name: "Create Poll" }).click();

    await expect(creatorPage).toHaveURL(/\/p\/([1-9A-HJ-NP-Za-km-z]{7})\/admin\?created=1/);
    await creatorPage.getByRole("link", { name: "Open voting page" }).click();
    await expect(creatorPage).toHaveURL(/\/p\/[1-9A-HJ-NP-Za-km-z]{7}$/);
    const pollUrl = creatorPage.url();

    // 2. Unauthenticated voter sees Sign in required prompt
    const voterCtx = await browser.newContext();
    const voterPage = await voterCtx.newPage();
    await voterPage.goto(pollUrl);

    await expect(voterPage.getByText("Sign in required to vote")).toBeVisible();
    await voterPage.getByRole("link", { name: "Sign in to vote" }).click();

    // 3. Sign in at /sign-in and return to poll
    await expect(voterPage).toHaveURL(/\/sign-in\?callbackUrl=/);
    await voterPage.getByLabel("Email").fill(`voter-${Date.now()}@example.com`);
    await voterPage.getByRole("button", { name: "Continue with Email" }).click();

    await expect(voterPage).toHaveURL(pollUrl);

    // 4. Cast vote now that user is signed in
    await voterPage.getByRole("radio", { name: "Roadmap" }).check();
    await voterPage.getByRole("button", { name: "Vote" }).click();
    await expect(voterPage.getByText("Thanks, you voted!")).toBeVisible();

    await creatorCtx.close();
    await voterCtx.close();
  });
});
