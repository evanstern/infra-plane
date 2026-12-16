// End-to-end walk of specs/059-alerts-and-detectors/quickstart.md steps 2, 3, 5 and 6, against the
// demo stack (IP_ALERTS=fake):
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The demo has a fake notifier `demo-push`, a generic sender `demo` (token `demo-token`, a public
// demo credential), a default route that also pushes resolved, and one detector of each kind. The
// control port 9503 lapses the demo heartbeat and reports how many pushes the fake notifier took.
// Every test leaves the stack as it found it (alerts resolved, heartbeat pinged).
import { expect, type Page, test } from "@playwright/test";

const CONTROL = "http://localhost:9503";
const AUTH = { authorization: "Bearer demo-token" };

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

const alert = (id: string, name: string, status: "firing" | "resolved", severity = "critical") => ({
  alerts: [{ id, name, status, severity, entity: "vm:9002", summary: `${name} on the demo VM` }],
});

async function pushesSent(page: Page): Promise<number> {
  const res = await page.request.get(`${CONTROL}/notifiers/demo-push`);
  expect(res.status()).toBe(200);
  return ((await res.json()) as { sent: number }).sent;
}

const item = (page: Page, name: string | RegExp) =>
  page.locator('a[href^="/inbox/alert.group%3A"]', { hasText: name });

test.describe("alerts and detectors walk", () => {
  test("quickstart 2: three firing posts are one Cannot-wait item with count 3 and one push", async ({
    page,
  }) => {
    const before = await pushesSent(page);
    for (let i = 0; i < 3; i++) {
      const res = await page.request.post("/api/alerts/intake/demo", {
        headers: AUTH,
        data: alert("e2e-disk", "Disk almost full", "firing"),
      });
      expect(res.status()).toBe(202);
    }
    await expect.poll(() => pushesSent(page)).toBe(before + 1);

    await signIn(page, "/inbox");
    const row = item(page, "Disk almost full");
    await expect(row).toBeVisible();
    await row.click();
    await expect(page.getByText(/seen 3 times/).first()).toBeVisible();
    await expect(page.getByRole("list", { name: "Pushes" })).toContainText("demo-push: sent");
  });

  test("quickstart 3: a second alert on the same VM joins the item, with no new push", async ({
    page,
  }) => {
    const before = await pushesSent(page);
    const res = await page.request.post("/api/alerts/intake/demo", {
      headers: AUTH,
      data: alert("e2e-load", "Load high", "firing", "warning"),
    });
    expect(res.status()).toBe(202);

    await signIn(page, "/inbox");
    const row = item(page, /2 alerts on/);
    await expect(row).toBeVisible();
    // The page is up, so any push the second alert caused would have been delivered by now.
    expect(await pushesSent(page)).toBe(before);
    await row.click();
    const list = page.getByRole("list", { name: "Alerts in this group" });
    await expect(list).toContainText("Disk almost full");
    await expect(list).toContainText("Load high");

    // Quickstart 4, as cleanup: resolving both removes the item and sends one resolved push.
    for (const [id, name] of [
      ["e2e-disk", "Disk almost full"],
      ["e2e-load", "Load high"],
    ] as const) {
      const done = await page.request.post("/api/alerts/intake/demo", {
        headers: AUTH,
        data: alert(id, name, "resolved"),
      });
      expect(done.status()).toBe(202);
    }
    await expect.poll(() => pushesSent(page)).toBe(before + 1);
    await signIn(page, "/inbox");
    await expect(item(page, /alerts on|Disk almost full|Load high/)).toHaveCount(0);
  });

  test("quickstart 5: a lapsed heartbeat is a down detector check, an Inbox item and a push", async ({
    page,
  }) => {
    const before = await pushesSent(page);
    const lapse = await page.request.post(`${CONTROL}/heartbeats/demo-heartbeat/lapse`);
    expect(lapse.status()).toBe(204);
    await expect.poll(() => pushesSent(page)).toBe(before + 1);

    await signIn(page, "/estate/reports/health");
    const checks = page.getByRole("region", { name: "Checks", exact: true });
    const row = checks.getByRole("row", { name: /demo-heartbeat detectors/ });
    await expect(row).toBeVisible();
    await expect(row.locator('[data-slot="status-badge"][data-family="Check"]')).toHaveAttribute(
      "data-state",
      "down",
    );

    await signIn(page, "/inbox");
    await expect(item(page, "demo-heartbeat")).toBeVisible();

    // Restore the stack: a ping brings the detector up and the group closes.
    const ping = await page.request.post(`${CONTROL}/heartbeats/demo-heartbeat/ping`);
    expect(ping.status()).toBe(204);
    await signIn(page, "/inbox");
    await expect(item(page, "demo-heartbeat")).toHaveCount(0);
  });

  test("quickstart 6: Settings lists the notifier, route, sender and detectors; a test push is recorded", async ({
    page,
  }) => {
    await signIn(page, "/settings?open=notifications");
    const section = page.getByTestId("notifications");
    await expect(section.getByRole("heading", { name: "Notifications", level: 2 })).toBeVisible();
    await expect(
      section.getByRole("list", { name: "Notifiers" }).getByText("demo-push", { exact: true }),
    ).toBeVisible();
    await expect(
      section.getByRole("list", { name: "Routes" }).getByText("default", { exact: true }),
    ).toBeVisible();
    await expect(
      section.getByRole("list", { name: "Senders" }).getByText("demo", { exact: true }),
    ).toBeVisible();
    for (const name of ["demo-heartbeat", "demo-idle-worker", "demo-backup-fresh"]) {
      await expect(
        section.getByRole("list", { name: "Detectors" }).getByText(name, { exact: true }),
      ).toBeVisible();
    }

    const before = await pushesSent(page);
    await section.getByRole("button", { name: "Send a test through demo-push" }).click();
    await expect(section.getByRole("status")).toContainText(
      "A test push was sent through demo-push",
    );
    await expect.poll(() => pushesSent(page)).toBeGreaterThan(before);
  });
});
