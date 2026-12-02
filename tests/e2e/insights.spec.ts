import { expect, test } from "@playwright/test";

test.describe("Feature 19 — Poll insights tab", () => {
  test("displays KPI tiles and < 5 votes empty state in admin Insights tab", async ({
    page,
  }) => {
    const createRes = await page.request.post("/api/v1/polls", {
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": `ins-e2e-${Date.now()}-abcdef`,
      },
      data: {
        question: "Insights E2E Poll?",
        type: "SINGLE",
        options: [{ label: "Yes" }, { label: "No" }],
      },
    });
    expect(createRes.status()).toBe(201);
    const created = (await createRes.json()) as {
      data: { code: string; adminKey?: string };
    };

    await page.goto(`/p/${created.data.code}/admin#key=${created.data.adminKey}`);
    await page.getByRole("tab", { name: "Insights" }).click();

    await expect(page.getByRole("heading", { name: "Poll Insights" })).toBeVisible();
    await expect(page.getByText("Unique viewers")).toBeVisible();
    await expect(page.getByText("Not enough data yet")).toBeVisible();
  });
});
