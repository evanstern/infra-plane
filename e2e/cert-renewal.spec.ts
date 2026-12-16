// End-to-end walk of specs/111-cert-renewal (SC3), against the demo stack with IP_EXPIRY=fake,
// IP_EXPIRY_CONTROL_PORT=9507 and IP_CERT_RENEWAL=fake:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The demo certificate wiki.example.internal:443 expires in about 5.5 days and has one renewal
// entry. Its Inbox item shows Renew; Renew opens a `cert.renew` plan; approving and applying it runs
// the fake renew and reload and the expiry watch re-checks the certificate, which now expires about
// 90 days out; the item leaves the Inbox and the Expiry report shows the new date. No host is
// touched. CI only; not run locally. It resets the certificate's date afterwards for the specs that
// follow (expiry.spec.ts expects it 5.5 days out).
import { expect, type Page, test } from "@playwright/test";

const CONTROL = process.env.IP_EXPIRY_CONTROL_URL ?? "http://127.0.0.1:9507";
const ITEM = "demo:certificate:wiki.example.internal:443";
const SCHEDULE = "Collect expiry readings";
const DAY = 86_400_000;

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

async function setNotAfter(notAfter: Date): Promise<void> {
  const res = await fetch(`${CONTROL}/expiry/demo/items/${encodeURIComponent(ITEM)}`, {
    method: "POST",
    body: JSON.stringify({ notAfter: notAfter.toISOString() }),
  });
  expect(res.status).toBe(204);
}

async function readAt(page: Page): Promise<string | null> {
  const res = await page.request.get("/api/expiry");
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { readAt: string | null }).readAt;
}

async function notAfterOf(page: Page): Promise<number> {
  const res = await page.request.get("/api/expiry");
  const report = (await res.json()) as { items: { id: string; notAfter: string }[] };
  return Date.parse(report.items.find((i) => i.id === ITEM)?.notAfter ?? "");
}

/** Runs the seeded `expiry.collect` schedule now and waits for the newer reading. */
async function collectNow(page: Page): Promise<void> {
  const before = await readAt(page);
  await page.goto("/agents#schedules");
  const row = page
    .getByRole("list", { name: "Schedules" })
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: SCHEDULE }) });
  await row.getByRole("button", { name: /^Run now/ }).click();
  await expect
    .poll(
      async () => {
        const at = await readAt(page);
        return at !== null && (before === null || at > before);
      },
      { timeout: 60_000 },
    )
    .toBe(true);
}

test.describe("renew a certificate through an approved plan", () => {
  test.setTimeout(240_000);

  test("Inbox Renew, approve, apply: the item leaves the Inbox and the report shows the new date", async ({
    page,
  }) => {
    await signIn(page, "/inbox");
    await setNotAfter(new Date(Date.now() + 5.5 * DAY));
    await collectNow(page);

    // The Inbox item for the covered certificate offers Renew first.
    await page.goto("/inbox");
    const item = page.getByText(/wiki\.example\.internal:443 expires in/);
    await expect(item).toBeVisible();
    await item.click();
    const detail = page.getByRole("article", { name: /wiki\.example\.internal:443 expires in/ });
    await detail.getByRole("link", { name: "Renew", exact: true }).click();

    // Renew plans once and opens the plan, which shows the exact commands. Nothing has run.
    await page.waitForURL(/\/plans\/[^/]+$/);
    await expect(
      page.getByRole("heading", {
        name: "Renew the certificate wiki.example.internal:443",
        level: 1,
      }),
    ).toBeVisible();
    await expect(page.getByText("Runs the renew and reload commands on")).toBeVisible();
    await page.getByRole("tab", { name: "Exactly what will run" }).click();
    await expect(page.getByText("'certbot' 'renew'")).toBeVisible();
    await expect(page.getByText("'systemctl' 'reload' 'nginx'")).toBeVisible();
    expect(await notAfterOf(page)).toBeLessThan(Date.now() + 10 * DAY);

    await page.getByRole("button", { name: /^Approve( only| rollback| delete)$/ }).click();
    await expect(page.getByLabel("Plan status: approved")).toBeVisible();
    await page.getByRole("button", { name: "Run now" }).click();
    await expect(page.getByLabel("Plan status: applied")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("outcome: succeeded")).toBeVisible();
    // The step's result is the page's Outcome line and the task log (step rows show state and time).
    await expect(
      page.getByText(/^succeeded: renewed: wiki\.example\.internal:443 now expires/),
    ).toBeVisible();
    await expect(
      page.getByRole("log", { name: "Task log" }).getByText(/\[step 1\] renewed: wiki\.example/),
    ).toBeVisible();

    // The item left the Inbox, and the Expiry report shows a date about 90 days out.
    await page.goto("/inbox");
    await expect(page.getByText(/wiki\.example\.internal:443 expires in/)).toHaveCount(0);
    await expect(page.getByText(/wiki\.example\.internal:443 expired/)).toHaveCount(0);
    expect(await notAfterOf(page)).toBeGreaterThan(Date.now() + 80 * DAY);
    // A renewed certificate is no longer on Needs you; it is on All, ending about 90 days out.
    await page.goto("/estate/reports/expiry?tab=all");
    const row = page.locator(`[data-slot="report-row"][data-subject="${ITEM}"]`);
    await expect(row).not.toHaveAttribute("data-flagged", "true");
    await expect(row).toContainText(/Expires in (89|90) days/);
  });

  test("the report row has a Renew button only on the covered certificate", async ({ page }) => {
    await signIn(page, "/estate/reports/expiry");
    // The button sits beside the row's link, in the same list item.
    await page.getByRole("tab", { name: /All/ }).click();
    await expect(page.getByRole("button", { name: /^Renew / })).toHaveCount(1);
    await expect(
      page
        .locator("li", { has: page.locator(`[data-subject="${ITEM}"]`) })
        .getByRole("button", { name: /^Renew / }),
    ).toBeVisible();
  });

  test.afterAll(async () => {
    // Put the certificate back where expiry.spec.ts expects it.
    await setNotAfter(new Date(Date.now() + 5.5 * DAY));
  });
});
