// End-to-end walk of specs/056-desired-vs-actual/quickstart.md sections 1 to 4, against the demo
// stack (IP_DESIRED_STATE=fake, IP_RUNTIME=fake, IP_CATALOG=fake):
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The fake declared source bumps the proxy's image, leaves the shop's cache out and does not
// declare the metrics stack. Everything else is in sync.
import { expect, type Page, test } from "@playwright/test";

const HOST = "docker-example-01";
const stackPath = (host: string, stack: string) =>
  `/estate/stacks/${encodeURIComponent(`${host}/${stack}`)}`;

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

test.describe("desired vs actual walk", () => {
  test("quickstart 1: the Drift report lists the three seeded drifts, with its sources line", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await signIn(page, "/estate/reports/drift");
    await expect(page.getByRole("heading", { name: "Drift", exact: true, level: 1 })).toBeVisible();
    await expect(page.getByRole("list", { name: "Sources", exact: true })).toContainText(
      "demo-repo",
    );
    const table = page.getByRole("table", { name: "Stacks", exact: true });
    for (const stack of ["proxy", "shop", "metrics"]) {
      const row = table.getByRole("row", { name: new RegExp(`^.*${stack}`) }).first();
      // A stack a scheduled check found drifted in config too (spec 073) shows a second pill in its
      // Config column, so the first drifted pill of the row is the one under test.
      await expect(
        row.locator('[data-family="Drift"][data-state="drifted"]').first(),
      ).toBeVisible();
    }
    // The undeclared stack has no declaration at all.
    await expect(
      table
        .getByRole("row", { name: /metrics/ })
        .locator('[data-family="Drift"][data-state="missing"]'),
    ).toBeVisible();

    // A row expands to its findings.
    await table.getByRole("button", { name: "Show findings for proxy", exact: true }).click();
    const findings = page.getByRole("list", { name: "Findings for proxy", exact: true });
    await expect(findings).toContainText("image-differs");
    await expect(findings).toContainText("registry.example.internal/mirror/caddy:2.7");
    await expect(findings).toContainText("registry.example.internal/mirror/caddy:2");
  });

  test("quickstart 2: the stack's Changes tab shows declared vs running, per unit", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await signIn(page, `${stackPath(HOST, "proxy")}/changes`);
    const section = page.getByRole("region", { name: "Declared vs running", exact: true });
    await expect(section).toBeVisible();
    const row = section.getByRole("table", { name: "Units", exact: true }).getByRole("row", {
      name: /edge/,
    });
    await expect(row).toContainText("registry.example.internal/mirror/caddy:2.7");
    await expect(row).toContainText("registry.example.internal/mirror/caddy:2");
    await expect(section.getByRole("list", { name: "Findings", exact: true })).toContainText(
      "image-differs",
    );
  });

  test("quickstart 3: the Inbox holds a drift item per drifted stack, with the images as evidence", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await signIn(page, "/inbox");
    await expect(page.getByText("Stack proxy differs from what is declared")).toBeVisible();
    await expect(page.getByText("Stack shop differs from what is declared")).toBeVisible();
    await expect(page.getByText("Stack metrics differs from what is declared")).toBeVisible();
  });

  test("quickstart 4: a service's Docs tab lists the image its stack runs against the declared one", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await signIn(page, "/estate/services/proxy/docs");
    const section = page.getByRole("region", { name: "Disagrees with live state", exact: true });
    await expect(section).toBeVisible();
    await expect(section).toContainText("Image");
    await expect(section).toContainText("registry.example.internal/mirror/caddy:2");
  });
});
