// End-to-end walk of specs/055-dependency-map/quickstart.md steps 1 to 4, against the demo stack
// (fake hypervisor, fake runtime with two stacks sharing a volume and a network, demo catalog):
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// Step 5 (asking the assistant) needs the model; the same answer is covered by the MCP tool tests.
// Step 3 edits the in-memory demo catalog, so the walk is serial.
import { expect, type Page, test } from "@playwright/test";

const HOST = "docker-example-01";
const stackPath = (stack: string) => `/estate/stacks/${encodeURIComponent(`${HOST}/${stack}`)}`;

async function signIn(page: Page, returnTo = "/"): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

test.describe.configure({ mode: "serial" });

test.describe("dependency map and blast radius", () => {
  test("quickstart 1: a reboot plan lists its blast radius", async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, "/estate");
    await page.getByRole("button", { name: "Reboot demo-web" }).click();
    await page.waitForURL(/\/plans\/[^/]+$/);
    await page.getByRole("tab", { name: "What it touches" }).click();
    await expect(page.getByRole("heading", { name: /^Blast radius: [1-9]/ })).toBeVisible();
    const list = page.locator('[data-slot="blast-radius"]');
    await expect(list.getByText(HOST, { exact: true })).toBeVisible();
    await expect(list.getByText("shop", { exact: true }).first()).toBeVisible();
    await expect(list.getByText("proxy", { exact: true }).first()).toBeVisible();
    await expect(
      list.getByText(/other entities are not touched|other entity is not touched/),
    ).toBeVisible();
  });

  test("quickstart 2: a stack sharing a volume lists the other stack on its Dependencies tab", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, stackPath("shop"));
    await page
      .getByRole("navigation", { name: "Tabs" })
      .getByRole("link", { name: "Dependencies" })
      .click();
    const needs = page.getByRole("table", { name: "Needs" });
    const row = needs
      .getByRole("row")
      .filter({ hasText: "Stack proxy" })
      .filter({ hasText: "mounts volume shared_assets" });
    await expect(row).toContainText("mounts volume shared_assets");
    await expect(row).toContainText("Discovered");
    await expect(page.getByRole("table", { name: "Needed by" })).toBeVisible();
  });

  test("quickstart 3: a declared link shows on both services' tabs", async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, "/estate/services/scratch");
    await page.getByRole("button", { name: "Edit facts" }).click();
    await page.getByRole("button", { name: "Add a dependency" }).click();
    await page.getByLabel("Depends on service 1").fill("shop");
    await page.getByLabel("Depends on label 1").fill("reads");
    await page.getByRole("button", { name: "Save" }).click();
    await page
      .getByRole("navigation", { name: "Tabs" })
      .getByRole("link", { name: "Dependencies" })
      .click();
    const needs = page.getByRole("table", { name: "Needs" });
    const row = needs.getByRole("row").filter({ hasText: "Service shop" });
    await expect(row).toContainText("depends on reads");
    await expect(row).toContainText("Declared");

    await page.goto("/estate/services/shop/dependencies");
    const by = page.getByRole("table", { name: "Needed by" });
    await expect(by.getByRole("row").filter({ hasText: "Service scratch" })).toContainText(
      "Declared",
    );
  });

  test("quickstart 4: the map highlights a selected VM's blast radius", async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, "/estate/map");
    const map = page.getByRole("group", { name: "Dependency map" });
    await expect(map).toBeVisible();
    const vm = map.locator('[data-key="vm:9001"]');
    await vm.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: /^Blast radius: [1-9]/ })).toBeVisible();
    await expect(map.locator(`[data-key="stack:${HOST}/shop"]`)).toHaveAttribute(
      "data-state",
      "affected",
    );
    await expect(map.locator('[data-state="dimmed"]').first()).toBeVisible();

    // Under 700 px the map gives way to the selected entity's Dependencies list.
    await page.setViewportSize({ width: 390, height: 800 });
    await expect(map).toBeHidden();
    await expect(
      page.getByTestId("map-narrow").getByRole("table", { name: "Needs" }),
    ).toBeVisible();
  });
});
