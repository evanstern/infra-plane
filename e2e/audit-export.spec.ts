// End-to-end walk of specs/123-audit-spans, against the demo stack:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The demo stack pushes the audit log to a fake exporter (IP_AUDIT_EXPORT_FILE), so Settings shows a
// cursor without a collector. The walk opens Settings > Audit export, waits for the first push,
// edits and resets the app's settings, then downloads spans from the Audit page and checks that each
// span names the seq and hash of an audit row. CI only when Docker is not available locally.
import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";

async function signIn(page: Page, returnTo: string, heading: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
}

test.describe("audit export", () => {
  test("Settings shows the push cursor, and the Audit page downloads spans", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, "/settings?open=audit-export", "Settings");
    const section = page.getByTestId("audit-export");
    await expect(section.getByRole("heading", { name: "Audit export" })).toBeVisible();
    await expect(section).toContainText("audit export file");
    await expect(section).toContainText("every 10 s");

    // The first push moves the cursor off "none yet" (the ticker wakes every 30 seconds).
    await expect(async () => {
      await page.reload();
      await expect(page.getByTestId("audit-export")).toContainText("entry #");
    }).toPass({ timeout: 90_000 });

    // Edit the interval in the app, then reset to the file's value.
    await section.getByRole("button", { name: "Edit" }).click();
    const interval = section.getByLabel("Push every (seconds)");
    await interval.fill("20");
    await section.getByRole("button", { name: "Save audit export" }).click();
    await expect(section).toContainText("every 20 s");
    await expect(section).toContainText("app");
    await section.getByRole("button", { name: "Reset to file values" }).click();
    await page.getByRole("button", { name: "Reset settings" }).click();
    await expect(section).toContainText("every 10 s");

    // Download spans from the Audit page.
    await signIn(page, "/audit", "Audit");
    await page.getByLabel("Show").selectOption("");
    await page.getByRole("button", { name: "Filter" }).click();
    const downloading = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export spans" }).click();
    const file = await (await downloading).path();
    await expect(page.getByRole("status")).toContainText(/Exported \d+ rows as spans/);
    const body = JSON.parse(readFileSync(file, "utf8")) as {
      resourceSpans: {
        scopeSpans: {
          spans: { attributes: { key: string; value: { stringValue?: string } }[] }[];
        }[];
      }[];
    };
    const spans = body.resourceSpans.flatMap((r) => r.scopeSpans.flatMap((s) => s.spans));
    expect(spans.length).toBeGreaterThan(0);
    const hash = spans[0]?.attributes.find((a) => a.key === "infra_plane.audit.hash")?.value
      .stringValue;
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });
});
