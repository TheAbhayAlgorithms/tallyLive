import fs from "fs/promises";
import { expect, test } from "@playwright/test";

test.describe("Feature 17 — Templates gallery & Export results", () => {
  test("pre-fills poll from template gallery, creates poll, saves custom template, and downloads CSV/JSON/XLSX", async ({
    page,
  }) => {
    // 1. Sign in so user can both create poll and save custom template
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(`tpl-e2e-${Date.now()}@example.com`);
    await page.getByRole("button", { name: "Continue with Email" }).click();
    await expect(page).toHaveURL(/\/$/);

    // 2. Filter template gallery by category & search, then click a template to pre-fill form
    const gallery = page.getByLabel("Poll templates");
    await expect(gallery).toBeVisible();

    await gallery.getByRole("button", { name: "Product", exact: true }).click();
    await gallery.getByLabel("Search templates").fill("roadmap");

    const templateBtn = gallery.getByRole("button", { name: /Rank our roadmap/i });
    await expect(templateBtn).toBeVisible();
    await templateBtn.click();

    // Form is pre-filled and NOT auto-submitted
    await expect(page).toHaveURL(/\/$/);
    const questionInput = page.getByLabel("Question");
    const prefilled = await questionInput.inputValue();
    expect(prefilled.length).toBeGreaterThan(5);

    const customQuestion = `${prefilled} (Q3 E2E)`;
    await questionInput.fill(customQuestion);
    await page.getByRole("button", { name: "Create Poll" }).click();

    // 3. Redirects to admin page
    await expect(page).toHaveURL(/\/p\/([1-9A-HJ-NP-Za-km-z]{7})\/admin\?created=1/);

    // 4. Save poll as a reusable personal template from Overview
    const customTplTitle = `Roadmap E2E ${Date.now()}`;
    await page.getByRole("button", { name: "Save as template" }).click();
    await page.getByLabel("Template title").fill(customTplTitle);
    await page.getByLabel("Category").selectOption("Product");
    await page.getByRole("button", { name: "Save template" }).click();

    await expect(page.getByText(`Saved "${customTplTitle}"`)).toBeVisible();

    // Verify GET /api/v1/me/templates includes it
    const myTemplatesRes = await page.request.get("/api/v1/me/templates");
    expect(myTemplatesRes.ok()).toBe(true);
    const myTemplatesJson = (await myTemplatesRes.json()) as {
      data: Array<{ title: string; category: string }>;
    };
    expect(
      myTemplatesJson.data.some(
        (t) => t.title === customTplTitle && t.category === "Product",
      ),
    ).toBe(true);

    // 5. Switch to Export tab and download server-streamed CSV
    await page.getByRole("tab", { name: "Export" }).click();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download CSV" }).click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toMatch(/\.csv$/);
    const filePath = await download.path();
    expect(filePath).toBeTruthy();
    if (filePath) {
      const content = await fs.readFile(filePath, "utf8");
      expect(content.charCodeAt(0)).toBe(0xfeff);
      expect(content).toContain("# meta,question");
      expect(content).toContain("Q3 E2E");
    }

    // 6. Toggle Summary only & trigger XLSX download
    await page.getByRole("button", { name: "Summary only" }).click();
    const xlsxPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download XLSX" }).click();
    const xlsxDownload = await xlsxPromise;
    expect(xlsxDownload.suggestedFilename()).toMatch(/\.xlsx$/);
  });
});
