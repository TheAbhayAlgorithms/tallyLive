import { expect, test } from "@playwright/test";

test.describe("Feature 2 — Voting on mobile viewport", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("votes on mobile, persists voted state on reload, and blocks double vote in second tab", async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const page = await context.newPage();

    // 1. Create a poll
    await page.goto("/");
    await page.getByLabel("Question").fill("Mobile voting check?");
    await page.getByPlaceholder("Option 1").fill("Coffee");
    await page.getByPlaceholder("Option 2").fill("Tea");
    await page.getByRole("button", { name: "Create Poll" }).click();

    await expect(page).toHaveURL(/\/p\/([1-9A-HJ-NP-Za-km-z]{7})\/admin\?created=1/);

    // 2. Navigate to voter page
    await page.getByRole("link", { name: "Open voting page" }).click();
    await expect(page).toHaveURL(/\/p\/[1-9A-HJ-NP-Za-km-z]{7}$/);

    // 3. Cast vote
    await page.getByRole("radio", { name: "Coffee" }).check();
    await page.getByRole("button", { name: "Vote" }).click();

    await expect(page.getByText("Thanks, you voted!")).toBeVisible();
    await expect(page.getByText("Your vote")).toBeVisible();
    await expect(page.getByText("1 (100%)")).toBeVisible();

    // 4. Reload and verify voted state persists from server
    await page.reload();
    await expect(page.getByText("Thanks, you voted!")).toBeVisible();
    await expect(page.getByText("Your vote")).toBeVisible();

    // 5. Second tab in same context cannot double vote
    const tab2 = await context.newPage();
    await tab2.goto(page.url());
    await expect(tab2.getByText("Thanks, you voted!")).toBeVisible();
    await expect(tab2.getByRole("button", { name: "Vote" })).toHaveCount(0);

    await context.close();
  });
});
