// End-to-end walk of specs/126-adapter-plugins, against the demo stack: the server runs the example
// plugin in-process (IP_PLUGIN_EXAMPLE_PORT=9513, demo only) and one health source reads through it.
// Settings > Adapter plugins marks it out of process, with its host and the source that uses it,
// and Check runs plugin.describe.
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
import { expect, type Page, test } from "@playwright/test";

async function signIn(page: Page): Promise<void> {
  await page.goto("/auth/sign-in?returnTo=/estate");
  await expect(page.getByRole("heading", { name: "Estate" })).toBeVisible();
}

test.describe("adapter plugins", () => {
  test("Settings lists the example plugin as out of process and Check describes it", async ({
    page,
  }) => {
    await signIn(page);
    await page.goto("/settings#plugins");
    const section = page.getByTestId("plugins");
    await expect(section.getByRole("heading", { name: "Adapter plugins" })).toBeVisible();

    const row = section.getByTestId("plugin-row-example");
    await expect(row.getByText("out of process")).toBeVisible();
    await expect(row.getByText("127.0.0.1:9513")).toBeVisible();
    await expect(row.getByText("example-plugin")).toBeVisible();

    await row.getByRole("button", { name: "Check" }).click();
    const result = row.locator('[data-slot="plugin-check-result"]');
    await expect(result).toContainText("protocol 1");
    await expect(result).toContainText("Health checks");
    await expect(row.locator('[data-slot="plugin-version"]')).toContainText("1.0.0");

    // A URL's path and any token never reach the page.
    await expect(section.getByText("/mcp")).toHaveCount(0);
  });

  test("the plugin-backed health source is part of the health report", async ({ page }) => {
    await signIn(page);
    const res = await page.request.get("/api/health/report");
    expect(res.ok()).toBe(true);
    const report = (await res.json()) as { sources: { name: string }[] };
    expect(report.sources.map((s) => s.name)).toContain("example-plugin");
  });
});
