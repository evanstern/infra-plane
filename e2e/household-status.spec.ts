// End-to-end walk of specs/133-household-status-page (SC6, SC7), against the demo stack, which runs
// the Cedar engine with `household@example.internal` bound to the household role:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The walk only reads, and asks for changes that are refused, so it leaves the estate alone.
import { expect, type Page, test } from "@playwright/test";

/**
 * Signs in as a fake issuer user: the sign-in redirect is read without following it, login_hint is
 * added to the issuer's authorize URL, and the browser goes there.
 */
async function signInAs(page: Page, email: string, returnTo: string): Promise<void> {
  const start = await page.request.get(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`, {
    maxRedirects: 0,
  });
  const location = start.headers().location;
  expect(location).toBeTruthy();
  const url = new URL(location ?? "");
  url.searchParams.set("login_hint", email);
  await page.goto(url.toString());
  await expect(page.getByRole("main")).toBeVisible();
}

const WORDS = ["Working", "Slow", "Not working", "Unknown"];

test.describe("household status page", () => {
  test("a household member signs in, lands on /status and sees plain states and the note", async ({
    page,
  }) => {
    await signInAs(page, "household@example.internal", "/status");
    await expect(page).toHaveURL(/\/status$/);
    await expect(page.getByRole("heading", { name: "Is everything working?" })).toBeVisible();

    // The minimal shell: who is signed in and sign out, and no top bar.
    await expect(page.getByText("Signed in as Fake Household Member")).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Estate" })).toHaveCount(0);

    // The three marked demo services, under their friendly names, each in one of four words.
    const rows = page.locator("[data-slot=household-service]");
    await expect(rows).toHaveCount(3);
    for (const name of ["The family shop", "Web gateway", "Network names"]) {
      await expect(page.getByRole("heading", { name, level: 2 })).toBeVisible();
    }
    for (const state of await page.locator("[data-slot=household-state]").allInnerTexts()) {
      expect(WORDS).toContain(state.trim());
    }

    // The operator's note on the shop is the reason, and no hosts or addresses show anywhere.
    const shop = rows.filter({ hasText: "The family shop" });
    await expect(shop.locator("[data-slot=household-reason]")).toHaveText(
      "Slower than usual while the nightly update runs.",
    );
    const text = (await page.locator("body").innerText()).toLowerCase();
    for (const internal of ["docker-example-01", "vm:", "stack:", "demo-checks"]) {
      expect(text, internal).not.toContain(internal);
    }
    await expect(page.getByText(/^Updated /)).toBeVisible();
  });

  test("a household member is sent back to /status from an operator page, and is refused the API", async ({
    page,
  }) => {
    await signInAs(page, "household@example.internal", "/status");
    await page.goto("/estate");
    await expect(page).toHaveURL(/\/status$/);
    await expect(page.getByRole("heading", { name: "Is everything working?" })).toBeVisible();

    const me = (await (await page.request.get("/api/authz/me")).json()) as {
      householdOnly: boolean;
      settings: boolean;
      canChange: boolean;
    };
    expect(me).toMatchObject({ householdOnly: true, settings: false, canChange: false });
    for (const path of ["/api/inventory", "/api/inbox", "/api/services", "/api/authz"]) {
      expect((await page.request.get(path)).status(), path).toBe(403);
    }
    expect((await page.request.get("/api/household/status")).status()).toBe(200);
  });

  test("an operator sets a status note on the service page and the household page shows it", async ({
    page,
    browser,
    baseURL,
  }) => {
    await signInAs(page, "operator@example.internal", "/estate/services/dns");
    const note = `Back by tonight (${Date.now()})`;
    const control = page.getByRole("region", { name: "Status note" });
    await expect(control).toBeVisible();
    await control.getByLabel("Note", { exact: true }).fill(note);
    await control.getByRole("button", { name: /Set note|Replace note/ }).click();
    await expect(control.getByText(/Shown to the household until you clear it/)).toBeVisible();

    const context = await browser.newContext(baseURL ? { baseURL } : {});
    const other = await context.newPage();
    await signInAs(other, "household@example.internal", "/status");
    const dns = other.locator("[data-slot=household-service]").filter({ hasText: "Network names" });
    await expect(dns.locator("[data-slot=household-reason]")).toHaveText(note);

    await control.getByRole("button", { name: "Clear note" }).click();
    await expect(control.getByText(/No note/)).toBeVisible();
    await other.reload();
    await expect(
      other
        .locator("[data-slot=household-service]")
        .filter({ hasText: "Network names" })
        .locator("[data-slot=household-reason]"),
    ).toHaveCount(0);
    await context.close();
  });
});
