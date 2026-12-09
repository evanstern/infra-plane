// The design-system gallery (spec 002, SC-004, SC-005), against the demo stack.
// Start the stack first: docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The test signs in the way quickstart.spec.ts does, opens /design in each theme, attaches a
// full-page screenshot, and asserts that no request for a font (or anything else) leaves the
// app's own origin.
import { expect, type Page, test } from "@playwright/test";

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("heading", { name: "Design system: Signal" })).toBeVisible();
}

for (const theme of ["light", "dark"] as const) {
  test(`gallery renders in the ${theme} theme and loads fonts from its own origin`, async ({
    page,
    baseURL,
  }, testInfo) => {
    const origin = new URL(baseURL ?? "http://localhost:8080").origin;
    const foreign: string[] = [];
    const fontRequests: string[] = [];
    page.on("request", (request) => {
      const url = request.url();
      // The sign-in redirect to the issuer is a navigation. Everything the page loads is not.
      const isNavigation = request.resourceType() === "document";
      if (!isNavigation && !url.startsWith("data:") && new URL(url).origin !== origin) {
        foreign.push(url);
      }
      if (request.resourceType() === "font") fontRequests.push(url);
    });

    // An explicit choice overrides the system preference and persists.
    await page.addInitScript((choice) => localStorage.setItem("ip-theme", choice), theme);
    await signIn(page, "/design");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);

    // Every state in every family shows, in both frames, with its icon and label.
    for (const frame of ["frame-light", "frame-dark"]) {
      const states = page.locator(`#states [data-testid=${frame}] [data-slot=status-badge]`);
      await expect(states).toHaveCount(28);
    }
    await expect(page.getByTestId("greyscale")).toHaveCount(2);

    // Wait for both self-hosted fonts to be used and loaded.
    await page.evaluate(async () => {
      await Promise.all([
        document.fonts.load('600 16px "Inter"'),
        document.fonts.load('400 13px "Geist Mono"'),
      ]);
    });
    const loaded = await page.evaluate(() =>
      [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family),
    );
    expect(loaded.join(",")).toContain("Inter");
    expect(loaded.join(",")).toContain("Geist Mono");

    expect(fontRequests.length).toBeGreaterThan(0);
    for (const url of fontRequests) expect(new URL(url).origin).toBe(origin);
    expect(foreign, `requests that left ${origin}`).toEqual([]);

    await testInfo.attach(`gallery-${theme}`, {
      body: await page.screenshot({ fullPage: true }),
      contentType: "image/png",
    });
  });
}
