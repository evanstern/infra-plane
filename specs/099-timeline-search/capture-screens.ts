// Captures the timeline search screens (spec 099, T007): the Timeline searched by a snapshot name,
// whose rows name the action and the snapshot, at 1440 px and 390 px, light and dark. Written to
// specs/099-timeline-search/screens/. Not part of any test run: it needs the demo stack (or the
// same server run natively with the compose demo env) on http://localhost:8080 and a browser.
//
//   node --experimental-strip-types specs/099-timeline-search/capture-screens.ts
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire("/opt/node-tools/")("playwright");
const BASE = process.env.CAPTURE_BASE ?? "http://localhost:8080";
const NAME = "pre-upgrade";

const browser = await chromium.launch(
  process.env.CAPTURE_CHROMIUM ? { executablePath: process.env.CAPTURE_CHROMIUM } : {},
);
const outDir = join(here, "screens");
mkdirSync(outDir, { recursive: true });

try {
  for (const scheme of ["light", "dark"] as const) {
    for (const width of [1440, 390] as const) {
      const context = await browser.newContext({
        viewport: { width, height: width === 1440 ? 900 : 844 },
        deviceScaleFactor: 1,
        colorScheme: scheme,
        baseURL: BASE,
      });
      const page = await context.newPage();
      await page.goto("/auth/sign-in?returnTo=/estate");
      await page.getByRole("heading", { name: "Estate" }).waitFor();

      // One named snapshot through its plan: proposed, approved, applied.
      const snap = `${NAME}-${scheme}-${width}`;
      await page.goto("/estate/vms/9003/snapshots");
      await page.getByLabel("Name", { exact: true }).fill(snap);
      await page.getByRole("button", { name: "Take snapshot" }).click();
      await page.waitForURL(/\/plans\/[^/]+$/);
      await page.getByRole("button", { name: "Approve" }).click();
      await page.getByLabel("Plan status: approved").waitFor();
      await page.getByRole("button", { name: "Apply" }).click();
      await page.getByLabel("Plan status: applied").waitFor({ timeout: 40_000 });

      await page.goto("/timeline");
      await page.getByLabel("Search").fill(NAME);
      await page.waitForURL(/q=pre-upgrade/);
      await page.locator("[data-slot=timeline-row]").first().waitFor();
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(400);
      await page.screenshot({
        path: join(outDir, `timeline-search-${width}-${scheme}.png`),
        fullPage: true,
      });
      await context.close();
    }
  }
} finally {
  await browser.close();
}
