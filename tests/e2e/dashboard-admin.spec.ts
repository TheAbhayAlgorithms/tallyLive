import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("Feature 20 — Creator dashboard & poll admin page", () => {
  test("creator lifecycle: create, dashboard list, edit, extend, close, duplicate, delete with undo", async ({
    page,
  }) => {
    // 1. Sign in as creator
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(`dash-e2e-${Date.now()}@example.com`);
    await page.getByRole("button", { name: "Continue with Email" }).click();
    await expect(page).toHaveURL(/\/$/);

    // 2. Create a poll
    await page.getByLabel("Question").fill("Dashboard E2E Lunch Poll?");
    await page.getByPlaceholder("Option 1").fill("Ramen");
    await page.getByPlaceholder("Option 2").fill("Biryani");
    await page.getByRole("button", { name: "Create Poll" }).click();

    await expect(page).toHaveURL(/\/p\/([1-9A-HJ-NP-Za-km-z]{7})\/admin\?created=1/);

    // 3. Edit question on Edit tab
    await page.getByRole("tab", { name: "Edit" }).click();
    await page.getByLabel("Question").fill("Dashboard E2E Dinner Poll?");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Changes saved.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Dashboard E2E Dinner Poll?" })).toBeVisible();

    // 4. Activity log records POLL_UPDATED & POLL_CREATED
    await page.getByRole("tab", { name: "Activity" }).click();
    await expect(page.getByText("POLL_UPDATED")).toBeVisible();
    await expect(page.getByText("POLL_CREATED")).toBeVisible();

    // 5. Overview: extend (+15 min) then close poll
    await page.getByRole("tab", { name: "Overview" }).click();
    await page.getByRole("button", { name: "+15 min" }).click();
    await page.getByRole("button", { name: "Close now" }).click();
    await page.getByRole("button", { name: "Confirm Close" }).click();
    await expect(page.getByText("CLOSED", { exact: true })).toBeVisible();

    // 6. Duplicate poll from admin Overview
    await page.getByRole("button", { name: "Duplicate poll" }).click();
    await expect(page).toHaveURL(/\/p\/([1-9A-HJ-NP-Za-km-z]{7})\/admin$/);
    await expect(page.getByText("OPEN", { exact: true })).toBeVisible();

    // 7. Navigate to /dashboard, search, delete with 10-second Undo
    await page.goto("/dashboard");
    await expect(page.getByRole("heading", { name: "Creator Dashboard" })).toBeVisible();

    // Axe accessibility check on /dashboard
    const axe = await new AxeBuilder({ page }).analyze();
    expect(axe.violations).toEqual([]);

    const pollHeadings = page.getByRole("link", { name: "Dashboard E2E Dinner Poll?" });
    await expect(pollHeadings.first()).toBeVisible();

    // Delete one poll and click Undo toast to restore it
    await page.getByRole("button", { name: "Delete Dashboard E2E Dinner Poll?" }).first().click();
    const undoBtn = page.getByRole("button", { name: "Undo" });
    await expect(undoBtn).toBeVisible();
    await undoBtn.click();
    await expect(pollHeadings.first()).toBeVisible();
  });

  test("permissions: non-owner cannot open admin, anonymous #key opens admin", async ({
    browser,
  }) => {
    // Part A: Owned poll denied to another signed-in user
    const ownerCtx = await browser.newContext();
    const ownerPage = await ownerCtx.newPage();

    await ownerPage.goto("/sign-in");
    await ownerPage.getByLabel("Email").fill(`perm-owner-${Date.now()}@example.com`);
    await ownerPage.getByRole("button", { name: "Continue with Email" }).click();
    await expect(ownerPage).toHaveURL(/\/$/);

    await ownerPage.getByLabel("Question").fill("Owner Private Admin Check?");
    await ownerPage.getByPlaceholder("Option 1").fill("A");
    await ownerPage.getByPlaceholder("Option 2").fill("B");
    await ownerPage.getByRole("button", { name: "Create Poll" }).click();
    await expect(ownerPage).toHaveURL(/\/p\/([1-9A-HJ-NP-Za-km-z]{7})\/admin\?created=1/);

    const match = ownerPage.url().match(/\/p\/([1-9A-HJ-NP-Za-km-z]{7})\/admin/);
    const ownedCode = match?.[1];
    expect(ownedCode).toBeTruthy();

    const otherCtx = await browser.newContext();
    const otherPage = await otherCtx.newPage();
    await otherPage.goto("/sign-in");
    await otherPage.getByLabel("Email").fill(`perm-other-${Date.now()}@example.com`);
    await otherPage.getByRole("button", { name: "Continue with Email" }).click();
    await expect(otherPage).toHaveURL(/\/$/);

    await otherPage.goto(`/p/${ownedCode}/admin`);
    await expect(otherPage.getByRole("heading", { name: "Admin access required" })).toBeVisible();
    await expect(otherPage.getByRole("button", { name: "Close now" })).toHaveCount(0);

    await ownerCtx.close();
    await otherCtx.close();

    // Part B: Anonymous admin #key link grants access while plain admin URL does not
    const anonCtx = await browser.newContext();
    const anonPage = await anonCtx.newPage();
    await anonPage.goto("/");
    await anonPage.getByLabel("Question").fill("Anon Key Admin Check?");
    await anonPage.getByPlaceholder("Option 1").fill("X");
    await anonPage.getByPlaceholder("Option 2").fill("Y");
    await anonPage.getByRole("button", { name: "Create Poll" }).click();
    await expect(anonPage).toHaveURL(/\/p\/([1-9A-HJ-NP-Za-km-z]{7})\/admin\?created=1/);

    const adminUrlValue = await anonPage.getByLabel("Secret admin link").inputValue();
    const anonMatch = adminUrlValue.match(/\/p\/([1-9A-HJ-NP-Za-km-z]{7})\/admin#key=(.+)$/);
    const anonCode = anonMatch?.[1];
    expect(anonCode).toBeTruthy();

    // Fresh context without #key= is denied
    const intruderCtx = await browser.newContext();
    const intruderPage = await intruderCtx.newPage();
    await intruderPage.goto(`/p/${anonCode}/admin`);
    await expect(intruderPage.getByRole("heading", { name: "Admin access required" })).toBeVisible();

    // Same fresh context with full #key= URL can administer, and voting page has no admin controls
    await intruderPage.goto(adminUrlValue);
    await expect(intruderPage.getByRole("button", { name: "Close now" })).toBeVisible();
    await intruderPage.goto(`/p/${anonCode}`);
    await expect(intruderPage.getByRole("button", { name: "Close now" })).toHaveCount(0);

    await anonCtx.close();
    await intruderCtx.close();
  });

  test("optimistic lock conflict: shows merge dialog when another edit bumped version", async ({
    browser,
  }) => {
    const ctx = await browser.newContext();
    const page1 = await ctx.newPage();

    await page1.goto("/");
    await page1.getByLabel("Question").fill("Concurrent Edit Test?");
    await page1.getByPlaceholder("Option 1").fill("One");
    await page1.getByPlaceholder("Option 2").fill("Two");
    await page1.getByRole("button", { name: "Create Poll" }).click();
    await expect(page1).toHaveURL(/\/p\/([1-9A-HJ-NP-Za-km-z]{7})\/admin\?created=1/);

    const adminUrl = await page1.getByLabel("Secret admin link").inputValue();
    const match = adminUrl.match(/\/p\/([1-9A-HJ-NP-Za-km-z]{7})\/admin#key=(.+)$/);
    const code = match?.[1] ?? "";
    const key = match?.[2] ?? "";

    // Open Edit tab on page1 (still holding version 1)
    await page1.getByRole("tab", { name: "Edit" }).click();
    await expect(page1.getByText("Version 1")).toBeVisible();

    // Simulate concurrent edit bumping version to 2
    const patchRes = await page1.request.patch(`/api/v1/polls/${code}`, {
      headers: {
        "Content-Type": "application/json",
        "X-Admin-Key": key,
      },
      data: { question: "Server Updated Question?", version: 1 },
    });
    expect(patchRes.status()).toBe(200);

    // Attempt stale save on page1 -> triggers 409 merge dialog
    await page1.getByLabel("Question").fill("Client Stale Question?");
    await page1.getByRole("button", { name: "Save changes" }).click();

    await expect(page1.getByRole("dialog", { name: "Edit conflict detected" })).toBeVisible();
    await expect(page1.getByText("Server Updated Question?")).toBeVisible();

    // Overwrite with latest version succeeds cleanly
    await page1.getByRole("button", { name: "Overwrite with my changes" }).click();
    await expect(page1.getByText("Changes saved.")).toBeVisible();
    await expect(page1.getByRole("heading", { name: "Client Stale Question?" })).toBeVisible();

    await ctx.close();
  });
});
