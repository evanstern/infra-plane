// End-to-end walk of specs/060-storage-health/quickstart.md sections 2 to 6, against the demo stack
// (IP_STORAGE=fake, IP_HEALTH=fake, IP_HYPERVISOR=fake):
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The demo has two fake storage instances (nas-a, nas-b), five shares, a fake mount probe with
// three client mounts on VMs 9001 and 9002, and 60 days of seeded samples; nas-a/media rises to
// fill in about 40 days. The control ports (9504 storage, 9505 mounts) change the fakes out of band.
import { expect, type Page, test } from "@playwright/test";

const MOUNT_CONTROL = process.env.IP_MOUNT_CONTROL_URL ?? "http://127.0.0.1:9505";
const STORAGE_CONTROL = process.env.IP_STORAGE_CONTROL_URL ?? "http://127.0.0.1:9504";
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

async function storageControl(path: string, body: object): Promise<void> {
  const res = await fetch(`${STORAGE_CONTROL}${path}`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  expect(res.status).toBe(204);
}

// Spec 082: re-scan, declared shares with permission reasons, grouping by instance. The demo's
// nas-b is a plain reader (File Station mode) and declares `downloads`, which it cannot read.
test.describe("shares re-scan, declared shares and grouping (spec 082)", () => {
  test.describe.configure({ mode: "serial" });

  test("story 3: the Shares page groups shares by instance, and the breadcrumb follows", async ({
    page,
  }) => {
    await signIn(page, "/estate/shares");
    await expect(page.getByRole("heading", { name: "Shares", level: 1 })).toBeVisible();
    const a = page.locator('[data-instance="nas-a"]');
    const b = page.locator('[data-instance="nas-b"]');
    await expect(a.getByRole("link", { name: "media" })).toBeVisible();
    await expect(a.getByRole("link", { name: "data" })).toBeVisible();
    await expect(b.getByRole("link", { name: "backups" })).toBeVisible();
    await expect(b.getByRole("link", { name: "photos" })).toBeVisible();
    await expect(a.getByRole("link", { name: "backups" })).toHaveCount(0);
    await expect(a.getByText(/Last scanned/)).toBeVisible();
    await expect(a.getByText(/Next scan/)).toBeVisible();
    await expect(page.getByRole("tree").getByRole("treeitem", { name: /^nas-b/ })).toBeVisible();

    await b.getByRole("link", { name: "backups" }).click();
    await expect(page).toHaveURL("/estate/shares/nas-b/backups");
    const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(crumbs.getByRole("link")).toHaveText(["Estate", "Shares", "nas-b", "backups"]);
    await crumbs.getByRole("link", { name: "nas-b" }).click();
    await expect(page).toHaveURL("/estate/shares/nas-b");
    await expect(page.getByRole("heading", { name: "nas-b", level: 1 })).toBeVisible();
  });

  test("story 2: a declared share the account cannot read shows the reason; granting it and re-scanning shows it normally", async ({
    page,
  }) => {
    await signIn(page, "/estate/shares/nas-b");
    const row = page.locator('[data-share="share:nas-b/downloads"]');
    await expect(row.getByText("Not visible")).toBeVisible();
    await expect(row.locator('[data-slot="share-reason"]')).toContainText("infra-plane-ro");
    await expect(row.locator('[data-slot="share-reason"]')).toContainText("Read only");
    await expect(page.getByText("Only shares this account can read are listed.")).toBeVisible();
    try {
      await storageControl("/storage/nas-b/shares/downloads/hidden", { hidden: false });
      await page.getByRole("button", { name: "Re-scan nas-b" }).click();
      await expect(row.getByRole("link", { name: "downloads" })).toBeVisible();
      await expect(row.getByText("Not visible")).toHaveCount(0);
      await expect(row).toContainText("Declared (file)");
    } finally {
      await storageControl("/storage/nas-b/shares/downloads/hidden", { hidden: true });
    }
    await page.getByRole("button", { name: "Re-scan nas-b" }).click();
    await expect(row.getByText("Not visible")).toBeVisible();
  });

  test("story 1: a change on the NAS shows after a re-scan, and Last scanned moves", async ({
    page,
  }) => {
    await signIn(page, "/estate/shares");
    const data = page.locator('[data-share="share:nas-a/data"]');
    await expect(data).toContainText("600 GB");
    const before = await page
      .locator('[data-instance="nas-a"] [data-slot="last-scanned"]')
      .textContent();
    try {
      await storageControl("/storage/nas-a/shares/data/use", { usedBytes: 700_000_000_000 });
      await page.waitForTimeout(1100);
      await page.getByRole("button", { name: "Re-scan nas-a" }).click();
      await expect(data).toContainText("700 GB");
      await expect(
        page.locator('[data-instance="nas-a"] [data-slot="last-scanned"]'),
      ).not.toHaveText(before ?? "");
    } finally {
      await storageControl("/storage/nas-a/shares/data/use", { usedBytes: 600_000_000_000 });
    }
    await page.getByRole("button", { name: "Re-scan all" }).click();
    await expect(data).toContainText("600 GB");
  });

  test("an operator adds a share, sees it not visible, and removes it", async ({ page }) => {
    await signIn(page, "/estate/shares/nas-a");
    await page.getByLabel("Share name").fill("archive");
    await page.getByRole("button", { name: "Add a share" }).click();
    const row = page.locator('[data-share="share:nas-a/archive"]');
    await expect(row.getByText("Not visible")).toBeVisible();
    await expect(row).toContainText("Declared (app)");
    await page.getByRole("button", { name: "Remove the declaration of archive" }).click();
    await expect(row).toHaveCount(0);
  });
});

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

    await page.goto("/settings?open=storage");
    const instances = page.getByRole("list", { name: "Storage instances" });
    await expect(instances.getByRole("listitem").filter({ hasText: "nas-a" })).toBeVisible();
    await expect(instances.getByRole("listitem").filter({ hasText: "nas-b" })).toBeVisible();
    await expect(page.getByRole("list", { name: "Mount probes" })).toBeVisible();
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
    await expect(
      page.getByRole("heading", {
        name: "Remount /mnt/media on web-01.example.internal",
        level: 1,
      }),
    ).toBeVisible();
    await page.getByRole("tab", { name: "Exactly what will run" }).click();
    await expect(page.getByText("storage.remount").first()).toBeVisible();
    await page.getByRole("button", { name: /^Approve( only| rollback| delete)$/ }).click();
    await expect(page.getByLabel("Plan status: approved")).toBeVisible();
    await page.getByRole("button", { name: "Run now" }).click();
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
    // The report opens on Needs you; every store is under All (spec 159).
    await signIn(page, "/estate/reports/storage?tab=all");
    await expect(page.getByRole("heading", { name: "Storage", level: 1 })).toBeVisible();
    await expect(page.getByTestId("report-sentence")).toContainText(/stores? (has|have) room/);
    const rows = page.locator('[data-slot="report-row"]');
    await expect(rows.locator("xpath=self::*[starts-with(@data-subject, 'share:')]")).toHaveCount(
      5,
    );
    await expect(rows.locator("xpath=self::*[starts-with(@data-subject, 'volume:')]")).toHaveCount(
      2,
    );
    await expect(
      rows.locator("xpath=self::*[starts-with(@data-subject, 'vm:')]").first(),
    ).toBeVisible();
    await expect(
      page.locator('[data-subject="share:nas-a/media"] [data-state="filling"]'),
    ).toBeVisible();
    await expect(
      rows.locator("xpath=self::*[starts-with(@data-subject, 'share:nas-b/')]"),
    ).toHaveCount(3);

    // A store that fills is on Needs you, with its fill date in words.
    await page.getByRole("tab", { name: /Needs you/ }).click();
    await expect(page.locator('[data-subject="share:nas-a/media"]')).toContainText("Fills around");
  });
});
