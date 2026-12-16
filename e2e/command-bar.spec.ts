// End-to-end walk of the command bar (specs/035-command-bar), against the demo stack (fake model,
// scripted document source "docs"):
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// Ctrl+K from the Inbox, go to demo-web, Run reboot lands on the prompt (and writes nothing),
// ask a question and the assistant panel opens with the turn; the header at five widths.
import { expect, type Page, test } from "@playwright/test";

const MODIFIER = process.platform === "darwin" ? "Meta" : "Control";
const WIDTHS = [1600, 1440, 1280, 820, 390];

async function signIn(page: Page, returnTo = "/"): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

const bar = (page: Page) => page.getByRole("dialog", { name: "Go to, run or ask" });
const field = (page: Page) => page.getByRole("combobox", { name: "Go to, run or ask" });

test.beforeEach(async ({ page }) => {
  await page.context().clearCookies();
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("opens from the Inbox with Ctrl+K and Escape returns focus", async ({ page }) => {
  await signIn(page, "/inbox");
  const trigger = page.getByRole("button", { name: "Go to, run or ask" });
  await trigger.focus();
  await page.keyboard.press(`${MODIFIER}+k`);
  await expect(bar(page)).toBeVisible();
  await expect(field(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(bar(page)).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("goes to demo-web by typing", async ({ page }) => {
  await signIn(page, "/inbox");
  await page.keyboard.press(`${MODIFIER}+k`);
  await field(page).fill("demo-w");
  await expect(page.getByRole("option").first()).toContainText("demo-web");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/estate\/vms\/9001$/);
});

test("jump to vm-9001 lists demo-web under Go to and opens it (spec 095)", async ({ page }) => {
  await signIn(page, "/inbox");
  await page.keyboard.press(`${MODIFIER}+k`);
  await field(page).fill("jump to vm-9001");
  await expect(page.getByRole("option").first()).toContainText("demo-web");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/estate\/vms\/9001$/);
});

test("Run reboot lands on the prompt and sends nothing but reads", async ({ page }) => {
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" && r.method() !== "HEAD") writes.push(`${r.method()} ${r.url()}`);
  });
  await signIn(page, "/estate/vms/9001");
  await page.keyboard.press(`${MODIFIER}+k`);
  await expect(page.getByRole("button", { name: /Scope: demo-web/ })).toBeVisible();
  await field(page).fill("reboot");
  await expect(page.getByRole("option").first()).toContainText("makes a plan");
  writes.length = 0;
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/estate\/vms\/9001\?run=reboot$/);
  await expect(page.getByText("Plan a reboot of demo-web?")).toBeVisible();
  // The action sits in the head's Actions menu (spec 142), so the menu's button takes the focus.
  await expect(page.getByRole("button", { name: "Actions for demo-web" })).toBeFocused();
  expect(writes).toEqual([]);
});

test("asking a question opens the assistant panel with the turn", async ({ page }) => {
  await signIn(page, "/estate");
  await page.keyboard.press(`${MODIFIER}+k`);
  await field(page).fill("which VMs run on node-a?");
  await page.getByRole("option", { name: /^Ask: which VMs run on node-a\?/ }).click();
  const panel = page.getByRole("complementary", { name: "Assistant" });
  await expect(panel).toBeVisible();
  await expect(panel.locator("[data-slot=turn]").first()).toContainText("which VMs run on node-a?");
  await expect(panel.locator("[data-slot=turn]").first()).toHaveAttribute("data-status", "done", {
    timeout: 40_000,
  });
});

test("typing schedule lists Schedules and New schedule; New schedule opens the form (spec 100)", async ({
  page,
}) => {
  await signIn(page, "/inbox");
  await page.keyboard.press(`${MODIFIER}+k`);
  await field(page).fill("schedule");
  await expect(page.getByRole("option", { name: /^Schedules/ })).toBeVisible();
  await page.getByRole("option", { name: /^New schedule/ }).click();
  await expect(page).toHaveURL(/\/agents\?new=schedule$/);
  await expect(page.getByRole("form", { name: "New schedule" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Schedules", level: 2 })).toBeFocused();
});

test("typing digest lists the Weekly digest and opens the latest one (spec 100)", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page, "/agents#reports");
  // The demo may have no digest yet: write one so there is a latest to open.
  const list = page.getByRole("list", { name: "Reports", exact: true });
  if ((await list.count()) === 0) {
    await page.getByRole("button", { name: "Write now" }).click();
    await page.waitForURL(/\/agents\/reports\/[^/]+$/);
    await page.goto("/agents#reports");
  }
  const latest = await list
    .getByRole("link", { name: "Weekly digest" })
    .first()
    .getAttribute("href");
  expect(latest).toMatch(/^\/agents\/reports\//);

  await page.goto("/inbox");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // The bar reads the newest report when it opens; wait for that read before choosing.
  const read = page.waitForResponse(
    (r) => new URL(r.url()).pathname === "/api/agents/reports" && r.request().method() === "GET",
  );
  await page.keyboard.press(`${MODIFIER}+k`);
  await read;
  await field(page).fill("digest");
  await expect(page.getByRole("option", { name: /^Weekly digest/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`${latest}$`));
  await expect(page.getByRole("heading", { name: "Weekly digest", level: 1 })).toBeVisible();
});

test.describe("header overlap", () => {
  for (const width of WIDTHS) {
    test(`the command bar field overlaps no header control at ${width} px`, async ({ page }) => {
      await signIn(page);
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/estate");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const result = await page.evaluate(() => {
        const trigger = document.querySelector('[data-testid="command-bar-trigger"]');
        const box = trigger?.getBoundingClientRect();
        const others = Array.from(document.querySelectorAll("header a, header button"))
          .filter((el) => el !== trigger && el.getAttribute("href") !== "#main")
          .map((el) => el.getBoundingClientRect())
          .filter((r) => r.width > 0 && r.height > 0);
        const overlaps = others.some(
          (r) =>
            !!box &&
            r.right > box.left + 0.5 &&
            r.left < box.right - 0.5 &&
            r.bottom > box.top + 0.5 &&
            r.top < box.bottom - 0.5,
        );
        const label = trigger?.querySelector("span");
        const labelVisible = !!label && label.getBoundingClientRect().width > 1;
        const kbd = trigger?.querySelector("kbd");
        const kbdVisible = !!kbd && kbd.getBoundingClientRect().width > 0;
        return { overlaps, labelVisible, kbdVisible, hasBox: !!box && box.width > 0 };
      });
      expect(result.hasBox).toBe(true);
      expect(result.overlaps).toBe(false);
      expect(result.labelVisible).toBe(width >= 800);
      expect(result.kbdVisible).toBe(width >= 900);
    });
  }
});
