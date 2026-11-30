import { expect, test } from "@playwright/test";

test.describe("Feature 6 — Share, join, and 404 check-code", () => {
  test("joins a poll via /join with whitespace and shows check-code form on unknown 404", async ({
    page,
  }) => {
    // 1. Join seeded poll PL10001 with extra whitespace
    await page.goto("/join");
    await page.getByPlaceholder(/Enter code/).fill("  PL1 0001  ");
    await page.getByRole("button", { name: "Go to poll" }).click();

    await expect(page).toHaveURL(/\/p\/PL10001$/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    // 2. Unknown valid-format code shows 404 with Check the code form
    await page.goto("/p/ZZZ9999");
    await expect(page.getByText("Poll not found")).toBeVisible();
    await expect(page.getByLabel("Check the code")).toBeVisible();
  });
});
