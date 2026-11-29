import { expect, test } from "@playwright/test";

test.describe("Feature 1 — Create a poll", () => {
  test("creates a poll end-to-end and lands on /p/[code]/admin?created=1", async ({ page }) => {
    await page.goto("/");

    const questionInput = page.getByLabel("Question");
    await expect(questionInput).toBeFocused();

    await questionInput.fill("Where should we host our next meetup?");
    await page.getByPlaceholder("Option 1").fill("Downtown Hub");
    await page.getByPlaceholder("Option 2").fill("Tech Park");

    // Press Enter in Option 2 to add Option 3
    await page.getByPlaceholder("Option 2").press("Enter");
    await page.getByPlaceholder("Option 3").fill("Rooftop Cafe");

    await page.getByRole("button", { name: "Create Poll" }).click();

    await expect(page).toHaveURL(/\/p\/[1-9A-HJ-NP-Za-km-z]{7}\/admin\?created=1/);
    await expect(page.getByText(/Poll created!/)).toBeVisible();
    await expect(page.getByAltText(/QR code for poll/)).toBeVisible();
    await expect(page.getByText("Save your secret admin link")).toBeVisible();
    await expect(page.getByRole("button", { name: "Copy admin link" })).toBeVisible();
  });
});
