import { expect, test } from "@playwright/test";

test.describe("PollPulse user flows", () => {
  test("creator registers, creates poll, voter votes live via SSE, and creator closes poll", async ({
    browser,
  }) => {
    const uniqueId = Date.now();
    const email = `creator-${uniqueId}@example.com`;
    const password = "password1234";

    // 1. Creator context: register & sign in
    const creatorContext = await browser.newContext();
    const creatorPage = await creatorContext.newPage();

    await creatorPage.goto("/signin");
    await creatorPage.getByRole("button", { name: "Register" }).click();
    await creatorPage.getByLabel("Name").fill("Test Creator");
    await creatorPage.getByLabel("Email").fill(email);
    await creatorPage.getByLabel("Password").fill(password);
    await creatorPage.getByRole("button", { name: "Create Account" }).click();

    await expect(creatorPage).toHaveURL(/\/dashboard/);
    await expect(creatorPage.getByText("No polls yet")).toBeVisible();

    // 2. Create a poll
    await creatorPage.getByRole("button", { name: "Create your first poll" }).click();
    await expect(creatorPage).toHaveURL(/\/polls\/new/);

    await creatorPage.getByLabel("Question").fill(`Best framework ${uniqueId}?`);
    await creatorPage.getByLabel("Option 1").fill("Next.js");
    await creatorPage.getByLabel("Option 2").fill("Remix");
    await creatorPage.getByRole("button", { name: "Launch Live Poll" }).click();

    await expect(creatorPage).toHaveURL(/\/p\/[A-Za-z0-9_-]+/);
    const pollUrl = creatorPage.url();
    await expect(creatorPage.getByText("0 total votes")).toBeVisible();

    // Toggle QR code
    await creatorPage.getByRole("button", { name: "QR Code" }).click();
    await expect(creatorPage.getByAltText(/QR code for poll/)).toBeVisible();

    // 3. Anonymous voter context: open poll and cast vote
    const voterContext = await browser.newContext();
    const voterPage = await voterContext.newPage();
    await voterPage.goto(pollUrl);

    await voterPage.getByRole("radio", { name: "Next.js" }).check();
    await voterPage.getByRole("button", { name: "Submit Vote" }).click();

    await expect(voterPage.getByText(/Thanks for voting!/)).toBeVisible();
    await expect(voterPage.getByText("1 total vote")).toBeVisible();

    // Creator page receives live SSE update without reloading
    await expect(creatorPage.getByText("1 total vote")).toBeVisible({ timeout: 5000 });
    await expect(creatorPage.getByText("1 (100%)")).toBeVisible({ timeout: 5000 });

    // 4. Creator closes poll from dashboard
    await creatorPage.goto("/dashboard");
    await expect(creatorPage.getByText(`Best framework ${uniqueId}?`)).toBeVisible();
    await creatorPage.getByRole("button", { name: "Close" }).first().click();
    await expect(creatorPage.getByText("Closed").first()).toBeVisible();

    // Voter reloads and sees voting is closed
    await voterPage.reload();
    await expect(voterPage.getByText("Voting is closed")).toBeVisible();

    await creatorContext.close();
    await voterContext.close();
  });
});
