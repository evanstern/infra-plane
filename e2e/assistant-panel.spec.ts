// End-to-end walk of the assistant panel (specs/033-assistant-panel), against the demo stack (fake
// model, scripted document source "docs"):
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// Open with Ctrl+J, ask, keep the conversation across pages (docked), close on navigation
// (overlay), the narrow sheet, Open in Ask, and the header at five widths.
import { expect, type Page, test } from "@playwright/test";

const Q1 = "Which VMs are running on node-a, and where is the backup runbook?";
const MODIFIER = process.platform === "darwin" ? "Meta" : "Control";

async function signIn(page: Page, returnTo = "/"): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

const panel = (page: Page) => page.getByRole("complementary", { name: "Assistant" });
const prompt = (page: Page) => page.getByLabel("Ask the assistant");
const turn = (page: Page, n: number) => panel(page).locator("[data-slot=turn]").nth(n);

async function askInPanel(page: Page, question: string, n: number): Promise<void> {
  await prompt(page).fill(question);
  await panel(page).getByRole("button", { name: "Ask", exact: true }).click();
  await expect(turn(page, n)).toHaveAttribute("data-status", "done", { timeout: 40_000 });
}

test.beforeEach(async ({ page }) => {
  // A known mode on every run: docked is the default.
  await page.context().clearCookies();
  await page.addInitScript(() => {
    try {
      localStorage.removeItem("ip-assistant-mode");
    } catch {
      // Storage can be blocked.
    }
  });
});

test.describe("docked panel at 1440 px", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page);
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test("opens with Ctrl+J, shows Here I can, and closes with focus back on the button", async ({
    page,
  }) => {
    await page.goto("/estate/vms/9001");
    const button = page.getByRole("button", { name: "Assistant" });
    await button.focus();
    await page.keyboard.press(`${MODIFIER}+j`);
    await expect(panel(page)).toBeVisible();
    await expect(prompt(page)).toBeFocused();
    await expect(panel(page).getByRole("heading", { name: "Here I can" })).toBeVisible();
    await expect(panel(page).locator("[data-slot=context-bar]")).toContainText("demo-web");

    // The route's profile (spec 042): a tool count, then the profile id and the ids it sends.
    const contextBar = panel(page).locator("[data-slot=context-bar]");
    await expect(contextBar.locator("[data-slot=tool-count]")).toContainText(/\d+ tools/);
    await contextBar.getByRole("button").first().click();
    await expect(contextBar.locator("[data-slot=profile-id]")).toContainText("estate.vm");
    await expect(contextBar.locator("[data-slot=context-sent]")).toContainText("9001");
    await contextBar.getByRole("button").first().click();

    await page.keyboard.press(`${MODIFIER}+j`);
    await expect(panel(page)).toBeHidden();
    await expect(button).toBeFocused();
  });

  test("asks, keeps the conversation across pages, and adds one Now looking at card", async ({
    page,
  }) => {
    await page.goto("/estate/vms/9001");
    await page.getByRole("button", { name: "Assistant" }).click();
    await askInPanel(page, Q1, 0);
    await expect(page).toHaveURL(/\/estate\/vms\/9001$/);
    await expect(turn(page, 0).locator("[data-slot=citation-chip]").first()).toBeVisible();
    // Same view as the last turn: no card.
    await expect(panel(page).locator("[data-slot=now-looking-at]")).toHaveCount(0);

    const tabs = page.getByRole("navigation", { name: "Tabs" });
    await tabs.getByRole("link", { name: "Backups" }).click();
    await expect(page).toHaveURL(/\/backups$/);
    await expect(panel(page)).toBeVisible();
    await expect(turn(page, 0)).toBeVisible();
    const card = panel(page).locator("[data-slot=now-looking-at]");
    await expect(card).toHaveCount(1);
    await expect(card).toContainText("Backups tab");
    await expect(panel(page).locator("[data-slot=context-bar]")).toContainText("Backups tab");

    // Several pages with no question: still one card, for the page the operator is on.
    await tabs.getByRole("link", { name: "Snapshots" }).click();
    await expect(card).toHaveCount(1);
    await expect(card).toContainText("Snapshots tab");

    // Back to the view of the last turn removes it.
    await tabs.getByRole("link", { name: "Overview" }).click();
    await expect(card).toHaveCount(0);

    // Asking after a card leaves a one-line marker before the new turn.
    await tabs.getByRole("link", { name: "Backups" }).click();
    await expect(card).toHaveCount(1);
    await askInPanel(page, Q1, 1);
    await expect(card).toHaveCount(0);
    await expect(panel(page).locator("[data-slot=view-marker]")).toContainText(
      "Now looking at: demo-web · Backups tab",
    );
  });

  test("stores where a question was asked, and Ask shows it", async ({ page }) => {
    await page.goto("/estate/vms/9001");
    await page.getByRole("button", { name: "Assistant" }).click();
    await askInPanel(page, Q1, 0);
    await panel(page).getByRole("link", { name: "Open in Ask" }).click();
    await page.waitForURL(/\/ask\/.+/);
    await expect(page.locator("[data-slot=asked-on]").first()).toContainText("Asked on VM");
  });

  test("hides the estate tree column while docked under 1600 px, and the Tree button shows", async ({
    page,
  }) => {
    await page.goto("/estate");
    await expect(page.getByRole("complementary", { name: "Estate tree" })).toBeVisible();
    await page.getByRole("button", { name: "Assistant" }).click();
    await expect(page.getByRole("complementary", { name: "Estate tree" })).toBeHidden();
    await expect(page.getByRole("button", { name: "Tree" })).toBeVisible();
    await page.setViewportSize({ width: 1600, height: 900 });
    await expect(page.getByRole("complementary", { name: "Estate tree" })).toBeVisible();
  });

  test("Open in Ask shows the conversation with its history", async ({ page }) => {
    await page.goto("/estate");
    await page.getByRole("button", { name: "Assistant" }).click();
    await askInPanel(page, Q1, 0);
    await panel(page).getByRole("link", { name: "Open in Ask" }).click();
    await page.waitForURL(/\/ask\/.+/);
    await expect(page.locator("[data-slot=turn]").first()).toContainText(Q1);
    await expect(page.getByRole("button", { name: "Assistant" })).toBeDisabled();
    await expect(page.getByRole("link", { name: Q1.slice(0, 20) }).first()).toBeVisible();
  });

  test("the mode toggle switches to overlay, which closes on navigation and reopens the same conversation", async ({
    page,
  }) => {
    await page.goto("/estate");
    await page.getByRole("button", { name: "Assistant" }).click();
    await askInPanel(page, Q1, 0);
    await panel(page)
      .getByRole("button", { name: /^Panel mode: docked/ })
      .click();
    await expect(panel(page).getByRole("button", { name: /^Panel mode: overlay/ })).toHaveText(
      "Overlay",
    );
    await page.getByRole("link", { name: "Plans" }).first().click();
    await page.waitForURL(/\/plans/);
    await expect(panel(page)).toBeHidden();
    await page.getByRole("button", { name: "Assistant" }).click();
    await expect(turn(page, 0)).toContainText("node-a");
    await expect(panel(page).locator("[data-slot=now-looking-at]")).toHaveCount(1);
  });

  test("Settings shows the mode choice beside the theme", async ({ page }) => {
    await page.goto("/settings?open=appearance");
    await expect(page.getByRole("radio", { name: "Docked" })).toBeChecked();
    await page.getByRole("radio", { name: "Overlay" }).check();
    await page.reload();
    await expect(page.getByRole("radio", { name: "Overlay" })).toBeChecked();
  });
});

test.describe("narrow screens", () => {
  test("a 390 px sheet minimises to a bar above the tab bar and restores", async ({ page }) => {
    await signIn(page);
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("/estate");
    await page.getByRole("button", { name: "Assistant" }).click();
    await expect(panel(page)).toBeVisible();
    await askInPanel(page, Q1, 0);
    await panel(page).getByRole("button", { name: "Minimise assistant" }).click();
    await expect(panel(page)).toBeHidden();
    const bar = page.getByRole("button", { name: /^Assistant · / });
    await expect(bar).toBeVisible();
    await bar.click();
    await expect(panel(page)).toBeVisible();
    await expect(turn(page, 0)).toBeVisible();
  });

  test("an empty sheet closes fully instead of minimising", async ({ page }) => {
    await signIn(page);
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("/estate");
    await page.getByRole("button", { name: "Assistant" }).click();
    await panel(page).getByRole("button", { name: "Minimise assistant" }).click();
    await expect(page.getByRole("button", { name: /^Assistant · / })).toHaveCount(0);
  });

  test("between 700 and 1000 px the panel lies over the page and stays open across pages", async ({
    page,
  }) => {
    await signIn(page);
    await page.setViewportSize({ width: 820, height: 900 });
    await page.goto("/estate");
    await page.getByRole("button", { name: "Assistant" }).click();
    await expect(panel(page)).toBeVisible();
    await expect(panel(page).getByRole("button", { name: /^Panel mode/ })).toHaveCount(0);
    // Below 1280 px the top bar keeps only Inbox and folds the other sections into one menu button
    // (labelled with the current section). The panel never covers the header, so the menu stays
    // reachable with the panel open.
    await page
      .getByRole("navigation", { name: "Main (compact)" })
      .getByRole("button", { name: "Estate" })
      .click();
    await page.getByRole("menuitem", { name: /^Plans/ }).click();
    await page.waitForURL(/\/plans/);
    await expect(panel(page)).toBeVisible();
  });
});

const WIDTHS = [1600, 1440, 1280, 820, 390];

test.describe("header overlap with the panel open", () => {
  for (const width of WIDTHS) {
    test(`the panel overlaps no header control at ${width} px`, async ({ page }) => {
      await signIn(page);
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/estate/vms/9001");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.getByRole("button", { name: "Assistant" }).click();
      await expect(panel(page)).toBeVisible();
      const result = await page.evaluate(() => {
        const aside = document.querySelector("#assistant-panel")?.getBoundingClientRect();
        const header = document.querySelector("header")?.getBoundingClientRect();
        const controls = Array.from(document.querySelectorAll("header a, header button"))
          .filter((el) => el.getAttribute("href") !== "#main")
          .map((el) => el.getBoundingClientRect())
          .filter((r) => r.width > 0 && r.height > 0);
        // The panel never starts above the bottom of the header, except as the full-height sheet.
        const underHeader = !!aside && !!header && aside.top >= header.bottom - 0.5;
        const sheet = !!aside && aside.width >= window.innerWidth - 0.5;
        const overlaps = controls.some(
          (r) =>
            !!aside &&
            r.right > aside.left + 0.5 &&
            r.left < aside.right - 0.5 &&
            r.bottom > aside.top + 0.5 &&
            r.top < aside.bottom - 0.5,
        );
        return { underHeader, sheet, overlaps };
      });
      if (!result.sheet) {
        expect(result.underHeader).toBe(true);
        expect(result.overlaps).toBe(false);
      }
    });
  }
});

test.describe("suggestion strip does not widen the page", () => {
  for (const width of [1440, 390]) {
    test(`more chips than fit leave the page without a sideways scroll at ${width} px`, async ({
      page,
    }) => {
      await signIn(page);
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/estate/vms/9001");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.getByRole("button", { name: "Assistant" }).click();
      await expect(panel(page)).toBeVisible();
      await askInPanel(page, Q1, 0);

      const strip = panel(page).locator("[data-slot=suggestion-strip]");
      await expect(strip).toBeVisible();
      // Make sure the strip holds more chips than fit, so chips lie outside its visible area.
      await strip.evaluate((el) => {
        const first = el.querySelector("[data-slot=suggestion-chip]");
        if (!first) return;
        while (el.scrollWidth <= el.clientWidth) {
          el.appendChild(first.cloneNode(true));
        }
      });
      const overflowing = await strip.evaluate((el) => el.scrollWidth > el.clientWidth);
      expect(overflowing).toBe(true);

      const result = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        scrollX: window.scrollX,
      }));
      expect(result.scrollWidth).toBeLessThanOrEqual(result.clientWidth);
      expect(result.scrollX).toBe(0);
    });
  }
});
