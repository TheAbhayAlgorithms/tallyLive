import { expect, test } from "@playwright/test";

test.describe("PollPulse scaffold", () => {
  test("home page renders and /api/v1/health returns 200", async ({ page, request }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "PollPulse" })).toBeVisible();

    const healthRes = await request.get("/api/v1/health");
    expect(healthRes.status()).toBe(200);
    expect(healthRes.headers()["x-request-id"]).toBeTruthy();

    const body = (await healthRes.json()) as {
      data: { status: string; db: boolean; redis: boolean; time: string };
    };
    expect(body.data.status).toBe("ok");
    expect(body.data.db).toBe(true);
    expect(body.data.redis).toBe(true);
    expect(body.data.time).toBeTruthy();
  });
});
