import { expect, test } from "@playwright/test";

test.describe("Feature 12 — Dynamic OG metadata & Shareable Result Cards", () => {
  test("sets OG/Twitter tags on /p/[code] and offers Download/Share card when closed", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByLabel("Question").fill("OG Card Share Test Poll?");
    await page.getByPlaceholder("Option 1").fill("Choice Alpha");
    await page.getByPlaceholder("Option 2").fill("Choice Beta");
    await page.getByRole("button", { name: "Create Poll" }).click();

    await expect(page).toHaveURL(/\/p\/([1-9A-HJ-NP-Za-km-z]{7})\/admin\?created=1/);

    // Close the poll right away from admin controls
    await page.getByRole("button", { name: "Close now" }).click();
    await page.getByRole("button", { name: "Confirm Close" }).click();
    await expect(page.getByText("CLOSED", { exact: true })).toBeVisible();

    // Open the public closed poll page
    await page.getByRole("link", { name: "Open voting page" }).click();
    await expect(page.getByText("This poll is closed")).toBeVisible();

    // Verify OG & Twitter meta tags
    const ogImg = page.locator('meta[property="og:image"]');
    await expect(ogImg).toHaveAttribute("content", /\/p\/[1-9A-HJ-NP-Za-km-z]{7}\/opengraph-image\?v=/);
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
      "content",
      "summary_large_image",
    );

    // Download card & Share card actions visible on closed poll
    const downloadLink = page.getByRole("link", { name: "Download card" });
    await expect(downloadLink).toBeVisible();
    await expect(page.getByRole("button", { name: "Share card" })).toBeVisible();

    const cardHref = await downloadLink.getAttribute("href");
    expect(cardHref).toBeTruthy();
    const cardRes = await page.request.get(cardHref ?? "");
    expect(cardRes.status()).toBe(200);
    expect(cardRes.headers()["content-type"]).toContain("image/png");
  });
});
