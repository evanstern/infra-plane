// End-to-end walk of specs/065-expiry-watch, against the demo stack with IP_EXPIRY=fake and
// IP_EXPIRY_CONTROL_PORT=9507:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The demo source has certificates 5.5, 20.5 and 75.5 days out and one expired 2 days ago, a domain
// 190 days out, a VPN node key 12.5 days out, and two tunnels (one not seen for 45 minutes). The
// control port moves its clock; a change shows after the next `expiry.collect` run, which the
// tests start with Run now on the seeded schedule.
import { expect, type Page, test } from "@playwright/test";

const CONTROL = process.env.IP_EXPIRY_CONTROL_URL ?? "http://127.0.0.1:9507";
const SCHEDULE = "Collect expiry readings";
const TUNNEL = encodeURIComponent("demo:tunnel:laptop-example");

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

async function control(path: string, body: unknown = {}): Promise<void> {
  const res = await fetch(`${CONTROL}/expiry/demo/${path}`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  expect(res.status).toBe(204);
}

async function readAt(page: Page): Promise<string | null> {
  const res = await page.request.get("/api/expiry");
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { readAt: string | null }).readAt;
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

const group = (page: Page, name: RegExp) => page.getByRole("region", { name });

test.describe.configure({ mode: "serial" });

test.describe("expiry watch", () => {
  test.setTimeout(180_000);

  test("the report lists items soonest first and the tunnel that is down", async ({ page }) => {
    await signIn(page, "/estate");
    await collectNow(page);

    // The Reports row links to it once a source is configured.
    await page.goto("/estate");
    await page
      .getByRole("navigation", { name: "Reports" })
      .getByRole("link", { name: "Expiry report" })
      .click();
    await expect(page).toHaveURL(/\/estate\/reports\/expiry$/);
    await expect(page.getByRole("heading", { name: "Expiry", level: 1 })).toBeVisible();

    // The report opens on Needs you; every item and tunnel is under All, soonest first (spec 159).
    await page.getByRole("tab", { name: /All/ }).click();
    const rows = page.locator('[data-slot="report-row"]');
    await expect(rows).toHaveCount(8);
    const subjects = await rows.evaluateAll((all) =>
      all.map((r) => r.getAttribute("data-subject") ?? ""),
    );
    // Items are soonest first; tunnels follow the items, in the order the source reports them.
    expect(subjects.slice(0, 6)).toEqual([
      "demo:certificate:old.example.internal:443",
      "demo:certificate:wiki.example.internal:443",
      "demo:vpn-key:docker-example-01",
      "demo:certificate:git.example.internal:443",
      "demo:certificate:www.example.internal:443",
      "demo:domain:example.internal",
    ]);
    expect(subjects.slice(6).sort()).toEqual([
      "demo:tunnel:docker-example-01",
      "demo:tunnel:laptop-example",
    ]);
    const row = (id: string) => page.locator(`[data-slot="report-row"][data-subject="${id}"]`);
    await expect(row("demo:certificate:old.example.internal:443")).toContainText("Expired");
    await expect(row("demo:certificate:wiki.example.internal:443")).toHaveAttribute(
      "data-flagged",
      "true",
    );
    await expect(row("demo:certificate:www.example.internal:443")).not.toHaveAttribute(
      "data-flagged",
      "true",
    );
    // The placed certificate's row opens its VM's Health tab; the end is in words.
    await expect(row("demo:certificate:wiki.example.internal:443")).toHaveAttribute(
      "href",
      "/estate/vms/9001/health",
    );
    await expect(row("demo:certificate:wiki.example.internal:443")).toContainText(
      "Expires in 5 days",
    );

    await expect(row("demo:tunnel:laptop-example")).toContainText("Down");
    await expect(row("demo:tunnel:laptop-example")).toHaveAttribute("data-flagged", "true");
    await expect(row("demo:tunnel:docker-example-01")).toContainText("Up");

    // The placed certificate also shows on its VM's Health tab.
    await page.goto("/estate/vms/9001/health");
    const section = page.getByRole("region", { name: "Expiry", exact: true });
    await expect(section.getByText("wiki.example.internal:443")).toBeVisible();
  });

  test("the Inbox groups move as time passes", async ({ page }) => {
    await signIn(page, "/inbox");
    // Six days on: wiki (5.5) has expired, the VPN key (12.5) is inside the soon window, the git
    // certificate (20.5) is inside the notice window only.
    await control("advance", { days: 6 });
    await collectNow(page);
    await page.goto("/inbox");

    await expect(
      group(page, /^Cannot wait/).getByText(/wiki\.example\.internal:443 expired/),
    ).toBeVisible();
    await expect(
      group(page, /^Cannot wait/).getByText(/old\.example\.internal:443 expired/),
    ).toBeVisible();
    await expect(
      group(page, /^Cannot wait/).getByText("Tunnel laptop-example is down"),
    ).toBeVisible();
    await expect(group(page, /^This week/).getByText(/docker-example-01 expires in/)).toBeVisible();
    await expect(
      group(page, /^When you can/).getByText(/git\.example\.internal:443 expires in/),
    ).toBeVisible();
    // One item per subject: the wiki certificate is in no other group.
    await expect(group(page, /^This week/).getByText(/wiki\.example\.internal/)).toHaveCount(0);

    // An item opens its evidence and offers no write action, only the report.
    await group(page, /^This week/)
      .getByText(/docker-example-01 expires in/)
      .click();
    const detail = page.getByRole("article", { name: /docker-example-01 expires in/ });
    await expect(detail.getByText(/Not valid after/)).toBeVisible();
    await expect(detail.getByRole("link", { name: "Open the Expiry report" })).toBeVisible();
  });

  test("a renewal and a tunnel seen again clear their items", async ({ page }) => {
    await signIn(page, "/inbox");
    const renewed = new Date(Date.now() + 200 * 86_400_000).toISOString();
    await control(`items/${encodeURIComponent("demo:certificate:wiki.example.internal:443")}`, {
      notAfter: renewed,
    });
    await control(`tunnels/${TUNNEL}`, { online: true, lastSeen: "now" });
    await collectNow(page);
    await page.goto("/inbox");
    await expect(page.getByRole("heading", { name: /^Cannot wait/ })).toBeVisible();
    await expect(page.getByText(/wiki\.example\.internal:443 expired/)).toHaveCount(0);
    await expect(page.getByText("Tunnel laptop-example is down")).toHaveCount(0);
    await expect(page.getByText(/old\.example\.internal:443 expired/)).toBeVisible();
  });

  test("editing a window in Settings changes the state on the report", async ({ page }) => {
    await signIn(page, "/settings?open=expiry-windows");
    const form = page.getByRole("form", { name: "Expiry windows" });
    await expect(form).toBeVisible();
    // The file value is shown as the baseline beside the field.
    await expect(form.locator('[data-baseline="noticeDays"]').first()).toHaveText("30");

    // The www certificate is about 69 days out: valid at 30 days notice, expiring at 100.
    const www =
      '[data-slot="report-row"][data-subject="demo:certificate:www.example.internal:443"]';
    await page.goto("/estate/reports/expiry?tab=all");
    await expect(page.locator(www)).not.toHaveAttribute("data-flagged", "true");

    await page.goto("/settings?open=expiry-windows");
    await form.getByLabel("Certificate notice days").fill("100");
    await form.getByRole("button", { name: "Save windows" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();

    await page.goto("/estate/reports/expiry?tab=all");
    await expect(page.locator(www)).toHaveAttribute("data-flagged", "true");

    // Reload keeps it; clearing the override puts the baseline back.
    await page.goto("/settings?open=expiry-windows");
    await expect(form.getByLabel("Certificate notice days")).toHaveValue("100");
    await form.getByRole("button", { name: "Clear overrides" }).click();
    await expect(form.getByLabel("Certificate notice days")).toHaveValue("");
    await page.goto("/estate/reports/expiry?tab=all");
    await expect(page.locator(www)).not.toHaveAttribute("data-flagged", "true");
  });

  test.afterAll(async () => {
    // Put the demo clock back for the specs that follow.
    await control("advance", { days: -6 });
    await control(`tunnels/${TUNNEL}`, {
      online: false,
      lastSeen: new Date(Date.now() - 45 * 60_000).toISOString(),
    });
    await control(`items/${encodeURIComponent("demo:certificate:wiki.example.internal:443")}`, {
      notAfter: new Date(Date.now() + 5.5 * 86_400_000).toISOString(),
    });
  });
});
