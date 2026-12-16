// End-to-end walk of specs/130-learned-baselines against the demo stack (IP_ALERTS=fake, which
// gives the fake history instance demo-history):
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The demo has one learned detector, `demo-learned-quiet`, on VM 9002, read from the fake metrics
// history (three weeks of a weekly shape, generated from the clock). The control port 9512 makes
// that subject drop; the alerts control port 9503 reports what the fake notifier was sent. The
// detector is Inbox only (no `push`), so the drop must reach the Inbox and never the phone. The
// walk leaves the stack as it found it (the subject restored).
import { expect, type Page, test } from "@playwright/test";

const HISTORY_CONTROL = "http://localhost:9512";
const ALERTS_CONTROL = "http://localhost:9503";
const DETECTOR = "demo-learned-quiet";
const SUBJECT = encodeURIComponent("vm:9002");

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

async function pushesSent(page: Page): Promise<number> {
  const res = await page.request.get(`${ALERTS_CONTROL}/notifiers/demo-push`);
  expect(res.status()).toBe(200);
  return ((await res.json()) as { sent: number }).sent;
}

const item = (page: Page) =>
  page.locator('a[href^="/inbox/alert.group%3A"]', { hasText: DETECTOR });

test.describe("learned baselines walk", () => {
  test("Settings shows the learned detector with its history source and the chart", async ({
    page,
  }) => {
    await signIn(page, "/settings?open=notifications");
    const section = page.getByTestId("notifications");
    await expect(
      section.getByRole("list", { name: "Detectors" }).getByText(DETECTOR, { exact: true }),
    ).toBeVisible();
    // The history source and the chart are in the detector's Details.
    await section.getByRole("button", { name: `Details of detector ${DETECTOR}` }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("demo-history");
    const baseline = dialog.getByRole("region", { name: `Baseline of ${DETECTOR}` });
    await expect(baseline).toBeVisible();
    await expect(baseline.locator('[data-slot="chart-block"]')).toBeVisible();
    await expect(baseline.getByText("Last 24 hours", { exact: true }).first()).toBeVisible();
    await expect(baseline.getByText("Usual for the hour", { exact: true }).first()).toBeVisible();
    await expect(baseline.getByText(/History from demo-history\./)).toBeVisible();
  });

  test("a dropped subject is a down detector and an Inbox item, and nothing is pushed", async ({
    page,
  }) => {
    const before = await pushesSent(page);
    const drop = await page.request.post(`${HISTORY_CONTROL}/history/${SUBJECT}/drop`);
    expect(drop.status()).toBe(204);
    try {
      await signIn(page, "/estate/reports/health");
      // The detector is a row on Needs you that says it is down; its baseline is on the Health
      // tab of the VM the row opens (spec 159).
      const row = page.locator('[data-slot="report-row"]', { hasText: DETECTOR });
      await expect(row).toBeVisible();
      await expect(row).toContainText("Down for");
      await row.click();
      await expect(page).toHaveURL(/\/estate\/vms\/9002\/health$/);
      await expect(
        page.getByRole("region", { name: "Checks", exact: true }).getByRole("region", {
          name: `Baseline of ${DETECTOR}`,
        }),
      ).toBeVisible();

      await signIn(page, "/inbox");
      await expect(item(page)).toBeVisible();
      await item(page).click();
      await expect(page.getByText(/of usual for/).first()).toBeVisible();

      // The page is up, so any push the drop caused would have been delivered by now.
      expect(await pushesSent(page)).toBe(before);
    } finally {
      const restore = await page.request.post(`${HISTORY_CONTROL}/history/${SUBJECT}/restore`);
      expect(restore.status()).toBe(204);
    }
    await signIn(page, "/inbox");
    await expect(item(page)).toHaveCount(0);
    expect(await pushesSent(page)).toBe(before);
  });
});
