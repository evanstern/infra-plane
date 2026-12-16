// End-to-end walk of the app shell (specs/032-app-shell-route-map), against the demo stack:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// Addresses (old ones redirect, the rest still resolve), the header at five widths, the estate
// tree column and drawer, the user menu and the entity tabs with Back.
import { expect, type Page, test } from "@playwright/test";
import { clickMoreTab } from "./entity-more";

async function signIn(page: Page, returnTo = "/"): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

const pathOf = (page: Page) => decodeURIComponent(new URL(page.url()).pathname);

async function expectWorkingPage(page: Page): Promise<void> {
  await expect(page.getByRole("main")).toBeVisible();
  await expect(page.getByText("Something went wrong")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Sign in" })).toHaveCount(0);
}

test.describe("address walk", () => {
  // Old addresses redirect once (spec D2, D3); the query string is carried over.
  const REDIRECTS: [from: string, to: string][] = [
    ["/", "/inbox"],
    ["/vms/9001", "/estate/vms/9001"],
    ["/backups", "/estate/reports/backups"],
    ["/backups/vm%3A9001", "/estate/vms/9001/backups"],
    ["/backups/service%3Adb", "/estate/reports/backups/service:db"],
  ];
  for (const [from, to] of REDIRECTS) {
    test(`${from} lands on ${to}`, async ({ page }) => {
      await signIn(page);
      await page.goto(from);
      await expect(page).toHaveURL((url) => decodeURIComponent(url.pathname) === to);
      await expectWorkingPage(page);
    });
  }

  // Addresses that worked before keep working at the same address.
  const UNCHANGED = [
    "/estate",
    "/estate/nodes/node-a",
    "/estate/vms/9001",
    "/estate/vms/9001/snapshots",
    "/estate/vms/9001/backups",
    "/estate/reports/backups",
    "/plans",
    "/ask",
    "/conversations",
    "/audit",
    "/settings",
    "/design",
  ];
  for (const address of UNCHANGED) {
    test(`${address} resolves`, async ({ page }) => {
      await signIn(page);
      await page.goto(address);
      expect(pathOf(page)).toBe(decodeURIComponent(address));
      await expectWorkingPage(page);
    });
  }

  // Agent keys became a section of Settings (spec 163): the old address leads there.
  test("/agent-keys leads to the Agent keys section of Settings", async ({ page }) => {
    await signIn(page);
    await page.goto("/agent-keys");
    await expect(page).toHaveURL(/\/settings\?open=agent-keys$/);
    await expect(page.getByRole("button", { name: "Agent keys", expanded: true })).toBeVisible();
    await expectWorkingPage(page);
  });

  // A page for an id that does not exist still lives at its address: no redirect.
  for (const address of [
    "/plans/urn%3Aip%3Aplan%3Amissing",
    "/ask/urn%3Aip%3Aconversation%3Amissing",
  ]) {
    test(`${address} stays at its address`, async ({ page }) => {
      await signIn(page);
      await page.goto(address);
      expect(pathOf(page)).toBe(decodeURIComponent(address));
      await expect(page.getByRole("main")).toBeVisible();
    });
  }

  test("a redirect keeps the query string", async ({ page }) => {
    await signIn(page);
    await page.goto("/vms/9001?from=bookmark");
    await expect(page).toHaveURL(/\/estate\/vms\/9001\?from=bookmark$/);
  });
});

test.describe("header", () => {
  test("skip link first, marking of the current section, user menu", async ({ page }) => {
    await signIn(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/estate/vms/9001");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("#main")).toBeFocused();

    const main = page.getByRole("navigation", { name: "Main", exact: true });
    await expect(main.getByRole("link", { name: "Estate" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(main.getByRole("link", { name: /^Plans/ })).not.toHaveAttribute(
      "aria-current",
      "page",
    );

    await page.getByRole("button", { name: /Account menu/ }).click();
    const items = page.getByRole("menuitem");
    await expect(items).toHaveText([
      "Audit",
      "Secrets",
      "Household status",
      "Settings",
      "Sign out",
    ]);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
  });
});

test.describe("sign out", () => {
  // TASK-156: a mouse click on Sign out closed the menu and unmounted the form before it posted.
  test("a mouse click on Sign out signs the person out", async ({ page }) => {
    await signIn(page);
    await page.goto("/inbox");
    expect((await page.request.get("/api/authz/me")).status()).toBe(200);
    await page.getByRole("button", { name: /Account menu/ }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page.getByText("signed out")).toBeVisible();
    expect((await page.request.get("/api/authz/me")).status()).toBe(401);
  });
});

const WIDTHS = [1600, 1440, 1280, 820, 390];

test.describe("header overlap", () => {
  for (const width of WIDTHS) {
    for (const address of ["/inbox", "/estate", "/estate/vms/9001"]) {
      test(`no two header controls overlap at ${width} px on ${address}`, async ({ page }) => {
        await signIn(page);
        await page.setViewportSize({ width, height: 900 });
        await page.goto(address);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        const boxes = await page.evaluate(() => {
          const controls = Array.from(document.querySelectorAll("header a, header button"));
          return controls
            .filter((el) => (el as HTMLAnchorElement).getAttribute("href") !== "#main")
            .map((el) => {
              const r = el.getBoundingClientRect();
              return {
                name: (el.textContent ?? "").trim() || el.getAttribute("aria-label") || el.tagName,
                x: r.x,
                y: r.y,
                w: r.width,
                h: r.height,
              };
            })
            .filter((b) => b.w > 0 && b.h > 0);
        });
        expect(boxes.length).toBeGreaterThan(2);
        for (const b of boxes) {
          // Every control stays inside the window.
          expect(b.x, b.name).toBeGreaterThanOrEqual(-0.5);
          expect(b.x + b.w, b.name).toBeLessThanOrEqual(width + 0.5);
        }
        for (let i = 0; i < boxes.length; i++) {
          for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i];
            const b = boxes[j];
            if (!a || !b) continue;
            const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
            const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
            expect(
              overlapX > 0.5 && overlapY > 0.5,
              `"${a.name}" overlaps "${b.name}" at ${width} px`,
            ).toBe(false);
          }
        }
      });
    }
  }

  test("1000 to 1279 px: the links collapse into one menu button; under 700 px a bottom tab bar", async ({
    page,
  }) => {
    await signIn(page);
    await page.setViewportSize({ width: 1100, height: 900 });
    await page.goto("/estate");
    await expect(page.getByRole("navigation", { name: "Main", exact: true })).toBeHidden();
    const compact = page.getByRole("navigation", { name: "Main (compact)" });
    await expect(compact.getByRole("button", { name: "Estate" })).toBeVisible();

    await page.setViewportSize({ width: 390, height: 800 });
    await expect(compact).toBeHidden();
    const bottom = page.getByRole("navigation", { name: "Sections" });
    await expect(bottom).toBeVisible();
    await expect(bottom.getByRole("link", { name: "Estate" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });
});

test.describe("estate tree", () => {
  test("a column from 1000 px on Estate and entity pages, not on Plans", async ({ page }) => {
    await signIn(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/estate");
    const tree = page.getByRole("tree", { name: "Estate" });
    await expect(tree).toBeVisible();
    await expect(tree.getByRole("treeitem", { name: /^node-a/ })).toBeVisible();
    await page.goto("/estate/vms/9001");
    await expect(tree.getByRole("treeitem", { name: /^demo-web/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await page.goto("/plans");
    await expect(page.getByRole("tree")).toHaveCount(0);
  });

  test("arrow keys move, Enter opens", async ({ page }) => {
    await signIn(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/estate");
    const tree = page.getByRole("tree", { name: "Estate" });
    await tree.getByRole("treeitem", { name: /^Estate/ }).focus();
    await page.keyboard.press("ArrowDown");
    await expect(tree.getByRole("treeitem", { name: /^node-a/ })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/estate\/nodes\/node-a$/);
  });

  test("under 1000 px a Tree button opens a drawer that closes on Escape and on a choice", async ({
    page,
  }) => {
    await signIn(page);
    await page.setViewportSize({ width: 820, height: 900 });
    await page.goto("/estate/vms/9001");
    await expect(page.getByRole("tree")).toHaveCount(0);
    await page.getByRole("button", { name: "Tree" }).click();
    const drawer = page.getByRole("dialog", { name: "Estate" });
    await expect(drawer).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();

    await page.getByRole("button", { name: "Tree" }).click();
    await drawer.getByRole("link", { name: "demo-db" }).click();
    await expect(page).toHaveURL(/\/estate\/vms\/9002$/);
    await expect(drawer).toBeHidden();
  });
});

test.describe("entity tabs", () => {
  test("each tab is an address and Back returns to the tab before", async ({ page }) => {
    await signIn(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/estate/vms/9001");
    const tabs = page.getByRole("navigation", { name: "Tabs" });
    await expect(tabs.getByRole("link")).toHaveText([
      "Overview",
      "Backups",
      "Snapshots",
      "Changes",
      // A failing check puts a dot on Health (spec 160): its text is read as "needs attention".
      /^Health(needs attention)?$/,
    ]);
    // Resources, Logs and Docs are under More (spec 156).
    await expect(tabs.getByRole("button", { name: "More" })).toBeVisible();

    await tabs.getByRole("link", { name: "Snapshots" }).click();
    await expect(page).toHaveURL(/\/estate\/vms\/9001\/snapshots$/);
    await tabs.getByRole("link", { name: "Backups" }).click();
    await expect(page).toHaveURL(/\/estate\/vms\/9001\/backups$/);
    await expect(tabs.getByRole("link", { name: "Backups" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    await page.goBack();
    await expect(page).toHaveURL(/\/estate\/vms\/9001\/snapshots$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/estate\/vms\/9001$/);
  });

  test("a tab under More opens by its address and marks the More button current", async ({
    page,
  }) => {
    await signIn(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/estate/vms/9001/logs");
    const tabs = page.getByRole("navigation", { name: "Tabs" });
    const more = tabs.getByRole("button", { name: "More: Logs" });
    await expect(more).toHaveAttribute("aria-current", "page");
    await expect(tabs.getByRole("link", { name: "Overview" })).not.toHaveAttribute(
      "aria-current",
      "page",
    );
    // The menu lists the More tabs and opens each by its own address.
    await clickMoreTab(page, "Resources");
    await expect(page).toHaveURL(/\/estate\/vms\/9001\/resources$/);
    await expect(tabs.getByRole("button", { name: "More: Resources" })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/estate\/vms\/9001\/logs$/);
  });

  test("arrow keys, Home and End move focus along the tabs", async ({ page }) => {
    await signIn(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/estate/vms/9001");
    const tabs = page.getByRole("navigation", { name: "Tabs" });
    await tabs.getByRole("link", { name: "Overview" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(tabs.getByRole("link", { name: "Backups" })).toBeFocused();
    await page.keyboard.press("End");
    // The More button is the last stop of a VM's tab row (spec 156).
    await expect(tabs.getByRole("button", { name: "More" })).toBeFocused();
    await page.keyboard.press("Home");
    await expect(tabs.getByRole("link", { name: "Overview" })).toBeFocused();
  });

  test("under 700 px the tabs are a 'Section: <tab>' menu button", async ({ page }) => {
    await signIn(page);
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("/estate/vms/9001");
    await expect(page.getByRole("navigation", { name: "Tabs" })).toBeHidden();
    await page.getByRole("button", { name: "Section: Overview" }).click();
    await page.getByRole("menuitemradio", { name: "Snapshots" }).click();
    await expect(page).toHaveURL(/\/estate\/vms\/9001\/snapshots$/);
    await expect(page.getByRole("button", { name: "Section: Snapshots" })).toBeVisible();
  });
});
