// End-to-end walk of specs/062-vm-console-resources/quickstart.md steps 1 to 5, against the demo
// stack (fake hypervisor, IP_MEDIA=fake):
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// Demo VMs: 9002 is over-allocated on CPU, 9003 (demo-ci) is short of memory, carries the passed-
// through GPU and hosts the fake media server (two transcodes, one in software).
import { expect, type Page, test } from "@playwright/test";

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

test.describe("VM console and resources walk", () => {
  test("quickstart 1: allocation, four charts, timeframe switch and hints", async ({ page }) => {
    await signIn(page, "/estate/vms/9003/resources");
    await expect(page.getByRole("heading", { name: "Allocation" })).toBeVisible();
    for (const name of ["CPU use", "Memory use", "Disk throughput", "Network throughput"]) {
      await expect(page.getByRole("heading", { name })).toBeVisible();
    }
    await page.getByRole("button", { name: "Last week" }).click();
    await expect(page.getByRole("button", { name: "Last week" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByText(/Evidence:/).first()).toBeVisible();

    await page.goto("/estate/vms/9002/resources");
    await expect(page.getByText(/CPU/).filter({ hasText: /cores/ }).first()).toBeVisible();
  });

  test("quickstart 2: the GPU VM shows its device and two transcodes, one in software", async ({
    page,
  }) => {
    await signIn(page, "/estate/vms/9003/resources");
    await expect(page.getByText("GPU, passed through")).toBeVisible();
    const transcodes = page.getByRole("heading", { name: "Transcodes" });
    await expect(transcodes).toBeVisible();
    await expect(page.getByText("software (GPU not used)")).toHaveCount(1);
    await expect(page.getByRole("cell", { name: "hardware", exact: true })).toHaveCount(1);
  });

  test("quickstart 3: console connects to the fake; the audit log has open and close", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await signIn(page, "/estate/vms/9003");
    await page.getByRole("button", { name: "Console of demo-ci" }).click();
    await expect(page.getByText("Open a console on demo-ci?")).toBeVisible();
    await page.getByRole("button", { name: "Open console on demo-ci" }).click();
    await expect(page).toHaveURL(/\/estate\/vms\/9003\/console$/);
    await expect(page.getByRole("status")).toHaveText("Connected", { timeout: 20_000 });
    await expect(page.locator("canvas")).toBeVisible();
    await page.getByRole("button", { name: "Close console" }).click();

    await page.goto("/audit");
    await expect(page.getByText("console.open").first()).toBeVisible();
    await expect(page.getByText("console.close").first()).toBeVisible();
  });

  test("quickstart 4: Grow disk makes a plan; a smaller size is refused; applying grows it", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await signIn(page, "/estate/vms/9001/resources");
    await page.getByRole("button", { name: /Grow disk scsi0/ }).click();
    const size = page.getByLabel(/New size of scsi0/);

    await size.fill("1");
    await page.getByRole("button", { name: "Make a plan" }).click();
    await expect(page.getByRole("alert")).toContainText(/only be grown|shrunk/i);

    await size.fill("48");
    await page.getByRole("button", { name: "Make a plan" }).click();
    await expect(page).toHaveURL(/\/plans\//);
    await expect(page.getByText(/48/).first()).toBeVisible();
    await expect(page.getByText(/filesystem/i).first()).toBeVisible();
    await page.getByRole("button", { name: /^Approve( only| rollback| delete)$/ }).click();
    await page.getByRole("button", { name: "Run now" }).click();
    await expect(page.getByText(/succeeded|applied/i).first()).toBeVisible({ timeout: 30_000 });

    await page.goto("/estate/vms/9001/resources");
    await expect(page.getByRole("list", { name: "Disks" }).getByText("48 GiB")).toBeVisible();
  });

  test("quickstart 5: an agent key is refused on the console route", async ({ request }) => {
    // Agent keys are refused on /api (and so on the console upgrade) before anything else; the
    // operations list for agents has no console operation (covered by the server tests).
    const res = await request.get("/api/console/9003", {
      headers: { authorization: "Bearer ipk_example" },
    });
    expect(res.status()).toBe(401);
  });
});
