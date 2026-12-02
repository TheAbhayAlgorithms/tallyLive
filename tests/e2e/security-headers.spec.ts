import { expect, test } from "@playwright/test";

test.describe("Feature 10 — Security headers, cookies, and 429 cooldown UI", () => {
  test("every HTML response sets strict CSP with nonce and required security headers", async ({
    page,
  }) => {
    const response = await page.goto("/");
    expect(response).not.toBeNull();
    const headers = response?.headers() ?? {};

    const csp = headers["content-security-policy"] ?? "";
    expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+'/);
    expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["permissions-policy"]).toContain("camera=()");
    expect(headers["strict-transport-security"]).toContain("max-age=31536000");

    // Verify /api/v1/health sets httpOnly, SameSite=Lax pp_voter cookie
    const apiRes = await page.request.get("/api/v1/health");
    const setCookie = apiRes.headers()["set-cookie"] ?? "";
    expect(setCookie).toContain("pp_voter=");
    expect(setCookie.toLowerCase()).toContain("httponly");
    expect(setCookie.toLowerCase()).toContain("samesite=lax");
  });

  test("shows 429 cooldown countdown UI when rate-limited", async ({ page }) => {
    await page.goto("/");

    // Mock 429 response with Retry-After header from POST /api/v1/polls
    await page.route("**/api/v1/polls", async (route) => {
      if (route.request().method() === "POST") {
        await route.fulfill({
          status: 429,
          headers: {
            "Content-Type": "application/problem+json",
            "Retry-After": "12",
          },
          body: JSON.stringify({
            type: "https://pollpulse.dev/errors/RATE_LIMITED",
            title: "Too many requests",
            status: 429,
            code: "RATE_LIMITED",
            detail: "Rate limit exceeded",
            requestId: "req-429-test",
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.getByLabel("Question").fill("Rate limited cooldown poll?");
    await page.getByPlaceholder("Option 1").fill("A");
    await page.getByPlaceholder("Option 2").fill("B");
    await page.getByRole("button", { name: "Create Poll" }).click();

    await expect(page.getByText(/Too many requests — try again in \d+s/)).toBeVisible();
    await expect(page.getByRole("button", { name: /Try again in \d+s/ })).toBeDisabled();
  });
});
