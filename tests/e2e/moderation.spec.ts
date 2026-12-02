import { expect, test } from "@playwright/test";

test.describe("Feature 18 — Moderation & reporting", () => {
  test("voter submits an abuse report from the poll footer", async ({ page }) => {
    const createRes = await page.request.post("/api/v1/polls", {
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": `mod-e2e-${Date.now()}-abcdef`,
      },
      data: {
        question: "Report E2E Poll?",
        type: "SINGLE",
        options: [{ label: "Alpha" }, { label: "Beta" }],
      },
    });
    expect(createRes.status()).toBe(201);
    const created = (await createRes.json()) as { data: { code: string } };

    await page.goto(`/p/${created.data.code}`);
    await page.getByRole("button", { name: "Report poll" }).click();
    await page.getByLabel("Reason").selectOption("SPAM");
    await page.getByLabel("Details (optional)").fill("Spam test report");
    await page.getByRole("button", { name: "Submit report" }).click();

    await expect(
      page.getByText("Thank you. Your report has been submitted."),
    ).toBeVisible();
  });
});
