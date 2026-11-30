import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("Feature 11 — Accessibility & responsive layout", () => {
  const routes = ["/", "/join", "/dev/results", "/dev/design"];

  for (const route of routes) {
    test(`${route} passes axe-core and has no horizontal overflow at 375px`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto(route);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow).toBe(false);

      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa"])
        .analyze();
      const seriousOrCritical = results.violations.filter(
        (v) => v.impact === "serious" || v.impact === "critical",
      );
      expect(seriousOrCritical).toEqual([]);
    });
  }

  test("theme toggle switches to dark mode without error", async ({ page }) => {
    await page.goto("/");
    const toggle = page.getByRole("button", { name: /Switch theme/ });
    await toggle.click();
    await expect(page.locator("html")).toHaveClass(/dark/);
  });
});
