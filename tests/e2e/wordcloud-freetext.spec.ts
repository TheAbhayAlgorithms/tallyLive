import { expect, test } from "@playwright/test";

test.describe("Feature 14 — Word cloud & Free-text polls", () => {
  test("creates a WORDCLOUD poll, submits multi-word chips, and switches to Table view", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByLabel("Question").fill("Word Cloud E2E: Favorite Tech?");
    await page.getByRole("button", { name: "Word cloud", exact: true }).click();
    await page.getByRole("button", { name: "Create Poll" }).click();

    await expect(page).toHaveURL(/\/p\/([1-9A-HJ-NP-Za-km-z]{7})\/admin\?created=1/);
    const match = page.url().match(/\/p\/([1-9A-HJ-NP-Za-km-z]{7})\/admin/);
    const code = match?.[1];
    expect(code).toBeTruthy();

    await page.goto(`/p/${code}`);
    const input = page.getByPlaceholder(/Type a word/i);
    await input.fill("GraphQL");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await input.fill("Postgres");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await page.getByRole("button", { name: "Vote", exact: true }).click();

    await expect(page.getByRole("img", { name: /Word cloud of 2 terms/i })).toBeVisible();
    await page.getByRole("button", { name: "Table view" }).click();
    await expect(page.getByRole("table")).toBeVisible();
    await expect(page.getByRole("cell", { name: "GraphQL" })).toBeVisible();
    await expect(page.getByRole("cell", { name: "Postgres" })).toBeVisible();
  });

  test("creates a FREETEXT poll with upvotes, submits answer, and upvotes on wall", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByLabel("Question").fill("Free Text E2E: Retro thoughts?");
    await page.getByRole("button", { name: "Free text" }).click();
    await page.getByLabel("Allow voters to upvote answers").check();
    await page.getByRole("button", { name: "Create Poll" }).click();

    await expect(page).toHaveURL(/\/p\/([1-9A-HJ-NP-Za-km-z]{7})\/admin\?created=1/);
    const match = page.url().match(/\/p\/([1-9A-HJ-NP-Za-km-z]{7})\/admin/);
    const code = match?.[1];
    expect(code).toBeTruthy();

    await page.goto(`/p/${code}`);
    await page
      .getByPlaceholder(/Share your response/i)
      .fill("More automated Playwright coverage!");
    await page.getByRole("button", { name: "Vote", exact: true }).click();

    await expect(page.getByText("More automated Playwright coverage!")).toBeVisible();
    const upvoteBtn = page.getByRole("button", { name: /Upvote answer/i });
    await upvoteBtn.click();
    await expect(upvoteBtn).toContainText("1");
  });
});
