// Captures the find-schedules-and-digest screens (spec 100, T003): the Agents page with its
// subtitle and section nav, and the command bar listing Schedules and the Weekly digest for
// "schedule" and "digest", at 1440 px and 390 px, light and dark. Written to
// specs/100-find-schedules-digest/screens/. Placeholders only.
//
// Not part of any test run: it needs the demo stack (the e2e setup) signed in as the operator.
//   BASE_URL=http://localhost:8080 CHROMIUM=/path/to/chrome node specs/100-find-schedules-digest/capture-screens.ts
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "screens");
const base = process.env.BASE_URL ?? "http://localhost:8080";
const executablePath = process.env.CHROMIUM;
const WIDTHS = [
  { name: "1440", width: 1440, height: 900 },
  { name: "390", width: 390, height: 844 },
] as const;

mkdirSync(out, { recursive: true });
const browser = await chromium.launch(executablePath ? { executablePath } : {});
for (const scheme of ["light", "dark"] as const) {
  for (const size of WIDTHS) {
    const ctx = await browser.newContext({
      viewport: { width: size.width, height: size.height },
      colorScheme: scheme,
    });
    const page = await ctx.newPage();
    const tag = `${size.name}-${scheme}`;
    await page.goto(`${base}/auth/sign-in?returnTo=${encodeURIComponent("/agents")}`);
    await page.getByRole("heading", { name: "Agents", level: 1 }).waitFor();
    // A digest to open: write one when the demo has none.
    if ((await page.getByRole("table", { name: "Reports", exact: true }).count()) === 0) {
      await page.getByRole("button", { name: "Write now" }).click();
      await page.waitForURL(/\/agents\/reports\/[^/]+$/);
      await page.goto(`${base}/agents`);
      await page.getByRole("heading", { name: "Agents", level: 1 }).waitFor();
    }
    await page.screenshot({ path: join(out, `agents-sections-${tag}.png`) });

    for (const query of ["schedule", "digest"]) {
      await page.goto(`${base}/agents`);
      await page.getByRole("heading", { name: "Agents", level: 1 }).waitFor();
      const read = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/agents/reports");
      await page.keyboard.press("Control+k");
      await read;
      await page.getByRole("combobox", { name: "Go to, run or ask" }).fill(query);
      await page.getByRole("option").first().waitFor();
      await page.screenshot({ path: join(out, `command-bar-${query}-${tag}.png`) });
    }
    await ctx.close();
  }
}
await browser.close();
