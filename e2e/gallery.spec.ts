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

// A hydration mismatch makes React discard the server render and reset the page. It must never
// happen: it logs a minified React error, and the recovery overrides the pre-paint theme.
function failOnPageErrors(page: Page): () => string[] {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
  page.on("console", (msg) => {
    if (msg.type() !== "error" && msg.type() !== "warning") return;
    const text = msg.text();
    if (/hydrat|Minified React error|did not match|#4(18|23|25)\b/i.test(text)) {
      problems.push(`console ${msg.type()}: ${text}`);
    }
  });
  return () => problems;
}

for (const theme of ["light", "dark"] as const) {
  test(`gallery renders in the ${theme} theme and loads fonts from its own origin`, async ({
    page,
    baseURL,
  }, testInfo) => {
    const problems = failOnPageErrors(page);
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

    // Every state in every family shows, in both frames, with its icon and label (116 with the Source check family (4), the Coverage family of spec 046, the Run family of spec 052, the Hygiene family of spec 048, the Hypothesis family of spec 053, the Drift family of spec 056, the Capacity family of spec 060 and the Provenance family and sources-disagree marker of spec 069 the Secret family of spec 057 and the Network family of spec 074 and the Expiry family of spec 065 and the Engine and Capability families of spec 082 and the Incident family of spec 066, plus the Backup flag "Not scheduled" of spec 109).
    for (const frame of ["frame-light", "frame-dark"]) {
      const states = page.locator(`#states [data-testid=${frame}] [data-slot=status-badge]`);
      await expect(states).toHaveCount(116);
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

    expect(problems()).toEqual([]);

    await testInfo.attach(`gallery-${theme}`, {
      body: await page.screenshot({ fullPage: true }),
      contentType: "image/png",
    });
  });
}

// No stored choice and a dark system preference: the page must start dark, hydrate cleanly, and
// stay dark after hydration.
test.describe("system dark preference, no stored choice", () => {
  test.use({ colorScheme: "dark" });

  test("the gallery hydrates cleanly and keeps data-theme dark", async ({ page }) => {
    const problems = failOnPageErrors(page);
    await signIn(page, "/design");
    expect(await page.evaluate(() => localStorage.getItem("ip-theme"))).toBeNull();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    // Hydration finishes after the first paint: wait for the app to be interactive, then re-check.
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("theme-toggle")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    expect(problems()).toEqual([]);
  });
});
