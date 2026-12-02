import { expect, test } from "@playwright/test";

test.describe("Feature 16 — Embeddable widget", () => {
  test("enables embedding from admin, loads /embed/[code] in iframe, votes, and emits resize + voted postMessages", async ({
    page,
  }) => {
    // 1. Create a poll
    const createRes = await page.request.post("/api/v1/polls", {
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": `embed-e2e-${Date.now()}-abcdef`,
      },
      data: {
        question: "Embed E2E: Favorite Framework?",
        type: "SINGLE",
        options: [{ label: "Next.js" }, { label: "Remix" }],
      },
    });
    expect(createRes.status()).toBe(201);
    const created = (await createRes.json()) as {
      data: { code: string; adminKey?: string };
    };
    const { code, adminKey } = created.data;

    // 2. Disabled by default
    await page.goto(`/embed/${code}`);
    await expect(page.getByText("Embedding is disabled for this poll.")).toBeVisible();

    // 3. Enable embedding from Admin Embed tab
    await page.goto(`/p/${code}/admin#key=${adminKey}`);
    await page.getByRole("tab", { name: "Embed" }).click();
    await page.getByLabel("Enable embedding on external websites").check();
    await page.getByRole("button", { name: "Save embed settings" }).click();
    await expect(page.getByText("Embed settings saved.")).toBeVisible();

    // 4. Host an iframe embed on a blank host page and listen to postMessage events
    await page.goto("about:blank");
    await page.evaluate((pollCode) => {
      const events: Array<{ type: string }> = [];
      (window as unknown as { __events: Array<{ type: string }> }).__events = events;
      window.addEventListener("message", (e) => {
        if (e.data && e.data.source === "pollpulse") {
          events.push(e.data);
        }
      });
      const iframe = document.createElement("iframe");
      iframe.id = "poll-frame";
      iframe.src = `http://localhost:3000/embed/${pollCode}?theme=light&results=1`;
      iframe.style.width = "100%";
      iframe.style.height = "340px";
      iframe.style.border = "0";
      document.body.appendChild(iframe);
    }, code);

    const frame = page.frameLocator("#poll-frame");
    await expect(frame.getByText("Embed E2E: Favorite Framework?")).toBeVisible();
    await expect(frame.getByText("Powered by PollPulse")).toBeVisible();

    await frame.getByRole("radio", { name: "Next.js" }).check();
    await frame.getByRole("button", { name: "Vote", exact: true }).click();
    await expect(frame.getByText("(100%)")).toBeVisible();

    const events = await page.evaluate(
      () => (window as unknown as { __events: Array<{ type: string }> }).__events,
    );
    expect(events.some((e) => e.type === "ready")).toBe(true);
    expect(events.some((e) => e.type === "resize")).toBe(true);
    expect(events.some((e) => e.type === "voted")).toBe(true);
  });
});
