import { expect, test } from "@playwright/test";

test.describe("Feature 13 — Presenter mode & audience screen", () => {
  test("fits 10 long options without overflow at 1920x1080 and 1024x768, supports keyboard shortcuts, and hides controls on /screen", async ({
    page,
  }) => {
    // 1. Create a 10-option poll via API using page.request
    const options = Array.from({ length: 10 }, (_, idx) => ({
      label: `Enterprise Initiative #${idx + 1} Long Roadmap Deliverable Title`,
    }));

    const createRes = await page.request.post("/api/v1/polls", {
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": `present-e2e-${Date.now()}-abcdef`,
      },
      data: {
        question: "Which 2027 strategic initiative should receive top engineering priority?",
        type: "SINGLE",
        options,
        resultsVisibility: "ALWAYS",
      },
    });
    expect(createRes.status()).toBe(201);
    const created = (await createRes.json()) as {
      data: { code: string; adminKey?: string };
    };
    const { code, adminKey } = created.data;
    expect(adminKey).toBeTruthy();

    // 2. Open Presenter view at 1920x1080
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto(`/p/${code}/present#key=${adminKey}`);

    await expect(page.getByRole("heading", { name: /2027 strategic initiative/i })).toBeVisible();
    await expect(page.getByRole("toolbar", { name: "Presenter controls" })).toBeVisible();
    await expect(page.getByAltText(`QR code for poll ${code}`)).toBeVisible();
    expect(await page.getByRole("meter").count()).toBe(10);

    const overflow1080 = await page.evaluate(() => ({
      h: document.documentElement.scrollHeight > window.innerHeight,
      w: document.documentElement.scrollWidth > window.innerWidth,
    }));
    expect(overflow1080).toEqual({ h: false, w: false });

    // 3. Test 1024x768 viewport with 10 long option labels -> no overflow
    await page.setViewportSize({ width: 1024, height: 768 });
    const overflow768 = await page.evaluate(() => ({
      h: document.documentElement.scrollHeight > window.innerHeight,
      w: document.documentElement.scrollWidth > window.innerWidth,
    }));
    expect(overflow768).toEqual({ h: false, w: false });

    // 4. Test keyboard shortcuts: Space (hide/show), S (sort), R (reset animation)
    await page.keyboard.press("Space");
    await expect(page.getByText("Results hidden on stage")).toBeVisible();
    await page.keyboard.press("Space");
    await expect(page.getByRole("meter").first()).toBeVisible();

    const sortBtn = page.getByRole("button", { name: /Original order|Sorted/ });
    const initialSortText = await sortBtn.innerText();
    await page.keyboard.press("s");
    await expect(sortBtn).not.toHaveText(initialSortText);

    await page.keyboard.press("r");
    await expect(page.getByRole("meter").first()).toBeVisible();

    // 5. Open read-only Audience Screen (/p/[code]/screen): admin controls must NEVER appear
    await page.goto(`/p/${code}/screen`);
    await expect(page.getByRole("heading", { name: /2027 strategic initiative/i })).toBeVisible();
    await expect(page.getByRole("toolbar", { name: "Presenter controls" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Start voting|Pause voting/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Close & reveal/ })).toHaveCount(0);
  });

  test("audience screen respects CREATOR_ONLY visibility without leaking counts", async ({
    page,
  }) => {
    const createRes = await page.request.post("/api/v1/polls", {
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": `screen-priv-${Date.now()}-abcdef`,
      },
      data: {
        question: "Private Creator Only Feedback Poll?",
        type: "SINGLE",
        options: [{ label: "Secret A" }, { label: "Secret B" }],
        resultsVisibility: "CREATOR_ONLY",
      },
    });
    expect(createRes.status()).toBe(201);
    const created = (await createRes.json()) as { data: { code: string } };

    await page.goto(`/p/${created.data.code}/screen`);
    await expect(page.getByText("Results are private to the host")).toBeVisible();
    await expect(page.getByRole("meter")).toHaveCount(0);
    await expect(page.getByRole("toolbar", { name: "Presenter controls" })).toHaveCount(0);
  });
});
