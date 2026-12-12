// End-to-end walk of specs/060-storage-health/quickstart.md sections 2 to 6, against the demo stack
// (IP_STORAGE=fake, IP_HEALTH=fake, IP_HYPERVISOR=fake):
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The demo has two fake storage instances (nas-a, nas-b), five shares, a fake mount probe with
// three client mounts on VMs 9001 and 9002, and 60 days of seeded samples; nas-a/media rises to
// fill in about 40 days. The control ports (9504 storage, 9505 mounts) change the fakes out of band.
import { expect, type Page, test } from "@playwright/test";

const MOUNT_CONTROL = process.env.IP_MOUNT_CONTROL_URL ?? "http://127.0.0.1:9505";
const WEB_HOST = "web-01.example.internal";
const MEDIA = "/estate/shares/nas-a/media";

async function signIn(page: Page, returnTo = "/"): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

async function setMountState(mountPoint: string, state: string): Promise<void> {
  const res = await fetch(
    `${MOUNT_CONTROL}/mounts/demo-probe/hosts/${WEB_HOST}/mounts/${encodeURIComponent(mountPoint)}/state`,
    { method: "POST", body: JSON.stringify({ state }) },
  );
  expect(res.status).toBe(204);
}

test.describe("storage health walk", () => {
  test("quickstart 2: the tree groups Shares by instance and Settings lists both", async ({
    page,
  }) => {
    await signIn(page, "/estate");
    const tree = page.getByRole("tree");
    await expect(tree.getByRole("treeitem", { name: /Shares/ })).toBeVisible();
    await expect(tree.getByRole("treeitem", { name: /^nas-a/ })).toBeVisible();
    await expect(tree.getByRole("treeitem", { name: /^nas-b/ })).toBeVisible();
    await expect(tree.getByRole("treeitem", { name: /scratch/ })).toBeVisible();

    await page.goto("/settings");
    const instances = page.getByRole("table", { name: "Storage instances" });
    await expect(instances.getByRole("row", { name: /nas-a/ })).toBeVisible();
    await expect(instances.getByRole("row", { name: /nas-b/ })).toBeVisible();
    await expect(page.getByRole("table", { name: "Mount probes" })).toBeVisible();
  });

  test("quickstart 3: the filling share shows the forecast chart and the Inbox says it will fill", async ({
    page,
  }) => {
    await signIn(page, MEDIA);
    await expect(page.getByRole("heading", { name: "nas-a/media", level: 1 })).toBeVisible();
    await expect(
      page.locator('[data-slot="capacity-chart"] [data-slot="chart-block"]'),
    ).toBeVisible();
    await expect(page.getByText(/Fills around \d{4}-\d{2}-\d{2}/)).toBeVisible();
    await expect(
      page.locator('[data-slot="capacity-chart"] [data-slot="status-badge"][data-state="filling"]'),
    ).toBeVisible();

    await page.goto("/inbox");
    await expect(page.getByText(/nas-a\/media will fill around \d{4}-\d{2}-\d{2}/)).toBeVisible();
  });

  test("quickstart 4 and 5: a stale mount is down on the Health tabs; Remount is a plan that heals it", async ({
    page,
  }) => {
    test.setTimeout(300_000);
    await setMountState("/mnt/media", "stale");
    await signIn(page, MEDIA);

    // The mount reads stale after the next probe (the demo probes every 60 s).
    const mounts = page.getByRole("table", { name: "Client mounts" });
    await expect(async () => {
      await page.reload();
      await expect(
        mounts.locator('[data-slot="status-badge"][data-state="down"]').first(),
      ).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 90_000 });

    // The share's Health tab and the VM's show the check down. Follow the tab link and wait for
    // the URL: a reload straight after the click would reload the page being left, and the tab
    // would never load. The check is down only after two consecutive failed results (one per 60 s
    // storage poll, and the table already shows the first), and the Health service reads them on
    // its own 60 s interval, so the tab can lag the table by up to two minutes; each retry reloads.
    await page
      .getByRole("navigation", { name: "Tabs" })
      .getByRole("link", { name: "Health" })
      .click();
    await expect(page).toHaveURL(`${MEDIA}/health`);
    const downCheck = (p: Page) =>
      p.getByRole("region", { name: "Checks", exact: true }).locator('[data-state="down"]').first();
    await expect(async () => {
      await page.reload();
      await expect(downCheck(page)).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 150_000 });
    await page.goto("/estate/vms/9001/health");
    await expect(downCheck(page)).toBeVisible();

    // Remount: a plan appears, approve it, apply it; the mount reads ok.
    await page.goto(MEDIA);
    await page.getByRole("button", { name: /^Remount \/mnt\/media/ }).click();
    await expect(page).toHaveURL(/\/plans\//);
    await expect(page.getByText("storage.remount").first()).toBeVisible();
    await page.getByRole("button", { name: "Approve" }).click();
    await expect(page.getByLabel("Plan status: approved")).toBeVisible();
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByText("outcome: succeeded")).toBeVisible();

    await page.goto(MEDIA);
    await expect(
      mounts.locator('[data-slot="status-badge"][data-state="up"]').first(),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /^Remount/ })).toHaveCount(0);

    // The Timeline records it on the share.
    await page.goto(`${MEDIA}/changes`);
    await expect(page.getByText(/Remounted \/mnt\/media/).first()).toBeVisible();
  });

  test("quickstart 6: the Storage report lists every share, volume and VM disk", async ({
    page,
  }) => {
    await signIn(page, "/estate/reports/storage");
    await expect(page.getByRole("heading", { name: "Storage", level: 1 })).toBeVisible();
    const table = page.getByRole("table", { name: "Storage subjects" });
    await expect(table.locator('[data-subject^="share:"]')).toHaveCount(5);
    await expect(table.locator('[data-subject^="volume:"]')).toHaveCount(2);
    await expect(table.locator('[data-subject^="vm:"]').first()).toBeVisible();
    await expect(
      table.locator('[data-subject="share:nas-a/media"] [data-state="filling"]'),
    ).toBeVisible();

    await page.getByLabel("Instance").selectOption("nas-b");
    await expect(table.locator('[data-subject^="share:"]')).toHaveCount(3);
  });
});
