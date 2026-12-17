// End-to-end walk of specs/129-network-discovery (SC1-SC3), against the demo stack with
// IP_DISCOVERY=fake and IP_DISCOVERY_CONTROL_PORT=9511:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The fake discovery sees three devices nothing accounts for (a label printer, a door camera and a
// garage sensor, all in the documentation address range); a fourth matches a VM's NIC and a fifth is
// in the fake NetBox, so neither raises an item. The walk adopts the printer through a plan (a
// catalog entry appears), ignores the camera (it leaves the Inbox), changes the camera's ports
// through the control port so it returns with a reason, and reads the source of truth's last import
// in Settings. Nothing runs on the demo node-a and no real network is probed. CI only; not run
// locally. Names are unique to this spec because the walks share one demo estate.
import { expect, type Page, test } from "@playwright/test";

const CONTROL = process.env.IP_DISCOVERY_CONTROL_URL ?? "http://127.0.0.1:9511";
const PRINTER = "label-printer-example";
const CAMERA = "door-camera-example";
const SENSOR = "garage-sensor-example";
const CAMERA_MAC = "02:00:00:00:a0:02";

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

/** Makes the passive instances read now (Settings, Refresh now), so the walk does not wait. */
async function observeNow(page: Page): Promise<void> {
  await page.goto("/settings?open=source-of-truth");
  const section = page.locator('[data-slot="discovery-settings"]');
  await section.getByRole("button", { name: "Refresh now" }).click();
  await expect(section.getByRole("button", { name: "Refresh now" })).toBeEnabled();
}

const itemTitle = (name: string) =>
  new RegExp(`(Unknown device found|Ignored device changed): ${name}`);

async function approveAndApply(page: Page): Promise<void> {
  await page.waitForURL(/\/plans\/[^/]+$/);
  await page.getByRole("button", { name: /^Approve( only| rollback| delete)$/ }).click();
  await expect(page.getByLabel("Plan status: approved")).toBeVisible();
  await page.getByRole("button", { name: "Run now" }).click();
  await expect(page.getByLabel("Plan status: applied")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("outcome: succeeded")).toBeVisible();
}

test.describe("network discovery", () => {
  test.setTimeout(240_000);
  test.describe.configure({ mode: "serial" });

  test("the Inbox lists the unknown devices and not the ones the estate accounts for", async ({
    page,
  }) => {
    await signIn(page, "/inbox");
    await observeNow(page);
    await page.goto("/inbox");
    for (const name of [PRINTER, CAMERA, SENSOR]) {
      await expect(page.getByText(itemTitle(name)).first()).toBeVisible();
    }
    // The VM NIC match and the NetBox device never raise an item.
    await expect(page.getByText(/core-switch-example/)).toHaveCount(0);
    await expect(page.getByText(/Unknown device found: 198\.51\.100\.101/)).toHaveCount(0);
  });

  test("adopt the printer: a plan, then a catalog entry and a known device", async ({ page }) => {
    await signIn(page, "/inbox");
    await page.getByText(itemTitle(PRINTER)).first().click();
    const detail = page.getByRole("article", { name: itemTitle(PRINTER) });
    await detail.getByRole("button", { name: "Adopt", exact: true }).click();
    const form = detail.getByRole("form", { name: "Adopt device" });
    await expect(form.getByLabel("Catalog name", { exact: true })).toHaveValue(PRINTER);
    await form.getByLabel("What it is for").fill("Prints shipping labels");
    await form.getByRole("button", { name: "Plan the adoption" }).click();

    // The plan names the catalog entry; nothing has been written yet.
    await page.waitForURL(/\/plans\/[^/]+$/);
    await expect(
      page.getByText(`Writes a catalog entry named ${PRINTER} for ${PRINTER}`),
    ).toBeVisible();
    const before = await page.request.get(`/api/services/${PRINTER}`);
    expect(before.status()).toBe(404);
    await approveAndApply(page);

    const after = await page.request.get(`/api/services/${PRINTER}`);
    expect(after.ok()).toBe(true);
    await page.goto("/inbox");
    await expect(page.getByText(itemTitle(PRINTER))).toHaveCount(0);
    // The device page links to the entry it wrote.
    const list = await page.request.get("/api/discovery/devices?state=adopted");
    const key = ((await list.json()) as { devices: { key: string }[] }).devices[0]?.key ?? "";
    await page.goto(`/estate/devices/${key}`);
    await expect(page.locator("dl").getByRole("link", { name: PRINTER })).toBeVisible();
  });

  test("ignore the camera: it leaves the Inbox, and returns when its ports change", async ({
    page,
  }) => {
    await signIn(page, "/inbox");
    await page.getByText(itemTitle(CAMERA)).first().click();
    const detail = page.getByRole("article", { name: itemTitle(CAMERA) });
    await detail.getByRole("button", { name: "Ignore", exact: true }).click();
    const form = detail.getByRole("form", { name: "Ignore device" });
    await form.getByLabel("Reason (optional)").fill("Belongs to the neighbouring office");
    await form.getByRole("button", { name: "Plan the ignore" }).click();
    await approveAndApply(page);

    await page.goto("/inbox");
    await expect(page.getByText(itemTitle(CAMERA))).toHaveCount(0);
    // The sensor, which nobody touched, is still there.
    await expect(page.getByText(itemTitle(SENSOR)).first()).toBeVisible();

    // Out of band, the camera opens a port; the next read changes its fingerprint.
    const set = await fetch(`${CONTROL}/devices/${encodeURIComponent(CAMERA_MAC)}/ports`, {
      method: "POST",
      body: JSON.stringify({ ports: [554] }),
    });
    expect(set.status).toBe(204);
    await observeNow(page);
    await page.goto("/inbox");
    await expect(page.getByText(/Ignored device changed: door-camera-example/)).toBeVisible();
  });

  test("the Unadopted group lists what is still unknown", async ({ page }) => {
    await signIn(page, "/estate");
    const tree = page.getByRole("tree", { name: "Estate" });
    await expect(tree.getByRole("treeitem", { name: /^Unadopted/ })).toBeVisible();
    await expect(tree.getByRole("treeitem", { name: new RegExp(`^${SENSOR}`) })).toBeVisible();
    // The adopted printer may show elsewhere in the tree (as a catalog service), never as an
    // unknown device row.
    await expect(tree.locator('a[href^="/estate/devices/"]', { hasText: PRINTER })).toHaveCount(0);
  });

  test("Settings shows the source of truth's last import and the scan subnet", async ({ page }) => {
    await signIn(page, "/settings?open=source-of-truth");
    const section = page.locator('[data-slot="discovery-settings"]');
    await expect(page.getByRole("heading", { name: "Source of truth", level: 2 })).toBeVisible();
    await section.getByRole("button", { name: "Import now" }).click();
    await expect(section.locator('[data-slot="sot-status"]')).toContainText(
      /last import (?!never)/,
    );
    await expect(section.locator('[data-slot="sot-status"]')).toContainText("1 devices");
    await expect(
      section.getByRole("button", { name: /^Scan 198\.51\.100\.0\/24 now$/ }),
    ).toBeVisible();
  });

  test("Scan now opens a plan that shows the traffic; approving it finds the host only a scan sees", async ({
    page,
  }) => {
    await signIn(page, "/settings?open=source-of-truth");
    await page
      .locator('[data-slot="discovery-settings"]')
      .getByRole("button", { name: /^Scan 198\.51\.100\.0\/24 now$/ })
      .click();
    await page.waitForURL(/\/plans\/[^/]+$/);
    // The brief's "Sends" fact states the traffic the scan puts on the network.
    await expect(
      page
        .locator("[data-slot=brief-facts]")
        .getByText("Traffic onto the network", { exact: false }),
    ).toBeVisible();
    await approveAndApply(page);
    await page.goto("/inbox");
    await expect(page.getByText(/Unknown device found: media-box-example/).first()).toBeVisible();
  });
});
