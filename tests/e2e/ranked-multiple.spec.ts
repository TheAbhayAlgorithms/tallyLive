import { expect, test } from "@playwright/test";

test.describe("Feature 8 — Multiple-choice & Ranked-choice E2E", () => {
  test("multiple choice enforces maxSelections and displays Percent of voters", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("radio", { name: "Multiple choice" }).click();
    await page.getByLabel("Maximum selections").fill("2");

    await page.getByLabel("Question").fill("Top 2 workshop topics?");
    await page.getByPlaceholder("Option 1").fill("GraphQL");
    await page.getByPlaceholder("Option 2").fill("Edge Caching");
    await page.getByPlaceholder("Option 2").press("Enter");
    await page.getByPlaceholder("Option 3").fill("Observability");

    await page.getByRole("button", { name: "Create Poll" }).click();
    await expect(page).toHaveURL(/\/p\/([1-9A-HJ-NP-Za-km-z]{7})\/admin\?created=1/);

    await page.getByRole("link", { name: "Open voting page" }).click();
    await expect(page.getByText("0 of 2 selected")).toBeVisible();

    await page.getByRole("checkbox", { name: /GraphQL/ }).check();
    await page.getByRole("checkbox", { name: /Edge Caching/ }).check();
    await expect(page.getByText("2 of 2 selected")).toBeVisible();
    await expect(page.getByRole("checkbox", { name: /Observability/ })).toBeDisabled();

    await page.getByRole("button", { name: "Vote" }).click();
    await expect(page.getByText("Thanks, you voted!")).toBeVisible();
    await expect(page.getByText("Percent of voters")).toBeVisible();
  });

  test("ranked choice supports keyboard-only reordering and shows IRV rounds + explainer", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("radio", { name: "Ranked" }).click();

    await page.getByLabel("Question").fill("Rank the team lunch spots?");
    await page.getByPlaceholder("Option 1").fill("Pho Kitchen");
    await page.getByPlaceholder("Option 2").fill("Taco Stand");
    await page.getByPlaceholder("Option 2").press("Enter");
    await page.getByPlaceholder("Option 3").fill("Noodle Bar");

    await page.getByRole("button", { name: "Create Poll" }).click();
    await expect(page).toHaveURL(/\/p\/([1-9A-HJ-NP-Za-km-z]{7})\/admin\?created=1/);

    await page.getByRole("link", { name: "Open voting page" }).click();

    // Verify ranked preference list & keyboard reordering using dnd-kit drag handle (Space -> ArrowDown -> Space)
    const firstHandle = page.getByRole("button", { name: /Reorder Pho Kitchen, current rank 1/ });
    const nextFrame = () =>
      page.evaluate(
        () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      );
    await firstHandle.focus();
    await page.keyboard.press("Space");
    await expect(firstHandle).toHaveAttribute("aria-pressed", "true");
    await nextFrame();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByText(/was moved over droppable area/)).toBeVisible();
    await nextFrame();
    await page.keyboard.press("Space");

    // Verify Taco Stand moved to Rank #1 via keyboard sort (or Move button check)
    await expect(
      page.getByRole("button", { name: /Reorder Taco Stand, current rank 1/ }),
    ).toBeVisible();

    // Submit ranked ballot
    await page.getByRole("button", { name: "Vote" }).click();
    await expect(page.getByText("Thanks, you voted!")).toBeVisible();
    await expect(page.getByText("Round 1 of 1")).toBeVisible();
    await expect(page.getByText(/Winner: Taco Stand/)).toBeVisible();

    // Open plain-language explainer popover
    await page.getByRole("button", { name: "How it works" }).click();
    await expect(page.getByRole("note")).toContainText("instant-runoff voting");
  });
});
