import { expect, test } from "@playwright/test";

test.describe("Feature 6 — Share, join, and 404 check-code", () => {
  test("joins a poll via /join with whitespace and shows check-code form on unknown 404", async ({
    page,
  }) => {
    // 1. Create a poll to get a valid base58 7-char code
    await page.goto("/");
    await page.getByLabel("Question").fill("Join flow test?");
    await page.getByPlaceholder("Option 1").fill("Yes");
    await page.getByPlaceholder("Option 2").fill("No");
    await page.getByRole("button", { name: "Create Poll" }).click();

    await expect(page).toHaveURL(/\/p\/([1-9A-HJ-NP-Za-km-z]{7})\/admin\?created=1/);
    const match = /\/p\/([1-9A-HJ-NP-Za-km-z]{7})\/admin/.exec(page.url());
    const code = match?.[1] ?? "";
    expect(code).toHaveLength(7);

    // 2. Join via /join with extra whitespace
    await page.goto("/join");
    await page.getByPlaceholder(/Enter code/).fill(`  ${code.slice(0, 3)} ${code.slice(3)}  `);
    await page.getByRole("button", { name: "Go to poll" }).click();

    await expect(page).toHaveURL(new RegExp(`/p/${code}$`));
    await expect(page.getByRole("heading", { name: "Join flow test?" })).toBeVisible();

    // 3. Unknown valid-format code shows 404 with Check the code form
    await page.goto("/p/ZZZ9999");
    await expect(page.getByText("Poll not found")).toBeVisible();
    await expect(page.getByLabel("Check the code")).toBeVisible();
  });
});
