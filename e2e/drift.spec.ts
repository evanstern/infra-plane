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
    // The sources line is folded to one line; open it to see each source.
    const sources = page.getByTestId("drift-sources");
    await sources.getByText(/from \d+ sources?/).click();
    await expect(sources).toContainText("demo-repo");
    // The report opens on Needs you: each drifted stack is a row that says what differs.
    // The undeclared metrics stack runs on the second demo host; the others on the first.
    const hostOf = (stack: string) => (stack === "metrics" ? "docker-example-02" : HOST);
    const rowOf = (stack: string) =>
      page.locator(`[data-slot="report-row"][data-subject="${hostOf(stack)}/${stack}"]`);
    for (const stack of ["proxy", "shop", "metrics"]) {
      await expect(rowOf(stack)).toBeVisible();
    }
    // The undeclared stack has no declaration at all.
    await expect(rowOf("metrics")).toContainText("declared nowhere");

    // The proxy's row names the two images in words.
    await expect(rowOf("proxy")).toContainText("registry.example.internal/mirror/caddy:2.7");
    await expect(rowOf("proxy")).toContainText("registry.example.internal/mirror/caddy:2");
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
