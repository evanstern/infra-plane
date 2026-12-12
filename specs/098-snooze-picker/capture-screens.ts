// Captures the snooze screens (spec 098, T004): the Snooze form with a quick choice chosen, and
// the "Pick a time" popover open on a calendar day, at 1440 px and 390 px, light and dark. Written
// to specs/098-snooze-picker/screens/. Placeholders only.
//
// Not part of any test run: it drives the demo stack the e2e walk uses (see e2e/inbox.spec.ts),
// signed in as the demo operator, and leaves the stack as it found it (the snooze is never sent).
//
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
//   node --experimental-strip-types specs/098-snooze-picker/capture-screens.ts
//
// BASE_URL overrides http://localhost:8080; PW_CHROMIUM points at a chromium binary when
// Playwright's own build is not installed.
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire("/opt/node-tools/")("playwright");
const base = process.env.BASE_URL ?? "http://localhost:8080";
const outDir = join(here, "screens");
mkdirSync(outDir, { recursive: true });

const ITEM = "/inbox/backup.verification-failed%3Avm%3A9002";
const browser = await chromium.launch(
  process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM, args: ["--no-sandbox"] } : {},
);
try {
  for (const scheme of ["light", "dark"] as const) {
    for (const width of [1440, 390] as const) {
      const context = await browser.newContext({
        viewport: { width, height: width === 1440 ? 900 : 844 },
        deviceScaleFactor: 1,
        colorScheme: scheme,
      });
      const page = await context.newPage();
      const shot = (name: string) =>
        page.screenshot({ path: join(outDir, `${name}-${width}-${scheme}.png`), fullPage: true });

      await page.goto(`${base}/auth/sign-in?returnTo=${ITEM}`);
      await page.getByRole("button", { name: "Snooze" }).click();
      const form = page.getByRole("form", { name: "Snooze" });
      await form.getByLabel("Reason").fill("Waiting for the maintenance window");

      // A quick choice, shown as text.
      await form.getByRole("button", { name: "Next week" }).click();
      await form.getByTestId("snooze-until").waitFor();
      await page.waitForTimeout(300);
      await shot("snooze-quick");

      // The picker, open on a day with a time.
      await form.getByRole("button", { name: "Pick a time" }).click();
      const picker = page.getByRole("dialog", { name: "Pick a time" });
      await picker.waitFor();
      const days = picker.locator("button[role=gridcell], td button").filter({ hasText: /^\d+$/ });
      await days.nth(20).click();
      await picker.getByLabel("Time").fill("14:30");
      await page.waitForTimeout(300);
      await shot("snooze-picker");
      await context.close();
    }
  }
} finally {
  await browser.close();
}
