// End-to-end walk of specs/043-unified-timeline/quickstart.md steps 2, 4, 6 and 8, against the demo stack.
// Start the stack first: docker compose -f deploy/compose.demo.yaml up -d --build --wait
import { expect, type Page, test } from "@playwright/test";

const VMID = 9001;
const VM_KEY = `vm:${VMID}`;

async function signIn(page: Page): Promise<void> {
  await page.goto("/auth/sign-in?returnTo=/estate");
  await expect(page.getByRole("heading", { name: "Estate" })).toBeVisible();
}

/** Propose, approve and apply a reboot of the demo VM in the browser. Resolves with the plan id. */
async function rebootDemoWeb(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Reboot demo-web" }).click();
  await page.waitForURL(/\/plans\/[^/]+$/);
  const planId = page.url().split("/plans/")[1] ?? "";
  await page.getByRole("button", { name: /^Approve( only| rollback| delete)$/ }).click();
  await expect(page.getByLabel("Plan status: approved")).toBeVisible();
  await page.getByRole("button", { name: "Run now" }).click();
  await expect(page.getByLabel("Plan status: applied")).toBeVisible({ timeout: 40_000 });
  return planId;
}

const rows = (page: Page) => page.locator("[data-slot=timeline-row]");

test.describe("unified timeline", () => {
  test("a reboot shows on /timeline, filters ride the address, and the VM's Changes tab matches", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await signIn(page);
    const planId = await rebootDemoWeb(page);

    // Step 2 (spec 145): the plan is one row saying where it ended; its three events (proposed,
    // approved, applied) open in place, oldest first, with a link to the plan.
    await page.goto("/timeline");
    await expect(page.getByRole("heading", { name: "Timeline", level: 1 })).toBeVisible();
    const planRow = page.locator(
      `[data-slot=timeline-row][data-plan-id="${decodeURIComponent(planId)}"]`,
    );
    await expect(planRow).toHaveCount(1);
    await expect(planRow).toContainText("applied, succeeded");
    await expect(planRow.locator("[data-slot=timeline-plan-event]")).toHaveCount(0);
    await planRow.getByRole("button").first().click();
    const planEvents = planRow.locator("[data-slot=timeline-plan-event]");
    await expect(planEvents).toHaveCount(3);
    expect(
      await planEvents.evaluateAll((els) => els.map((e) => e.getAttribute("data-kind"))),
    ).toEqual(["plan.proposed", "plan.approved", "change.applied"]);
    const times = await planEvents
      .locator("time")
      .evaluateAll((els) => els.map((e) => e.getAttribute("datetime") ?? ""));
    expect([...times].sort()).toEqual(times);
    await expect(planRow.getByRole("link", { name: /Open the plan/ })).toHaveAttribute(
      "href",
      `/plans/${planId}`,
    );

    // Step 4: filter to the VM and the last hour; the address carries the filters; Back returns
    // to the unfiltered list; Clear resets.
    await page.getByLabel("Entity").fill(VM_KEY);
    await page.getByLabel("Time window").selectOption("1h");
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(page).toHaveURL(/entity=vm%3A9001|entity=vm:9001/);
    await expect(page).toHaveURL(/window=1h/);
    await expect(rows(page).first()).toBeVisible();
    const entities = await rows(page).locator("a.mono").allTextContents();
    expect(entities.length).toBeGreaterThan(0);
    for (const e of entities) expect(e).toBe(VM_KEY);
    const filteredCount = await rows(page).count();

    await page.goBack();
    await expect(page.getByLabel("Entity")).toHaveValue("");
    await page.goForward();
    await expect(page.getByLabel("Entity")).toHaveValue(VM_KEY);
    await page.getByRole("button", { name: "Clear" }).click();
    await expect(page).not.toHaveURL(/entity=/);
    await expect(page.getByLabel("Entity")).toHaveValue("");

    // Step 8: the VM page's Changes tab shows that entity's events, with no entity filter.
    await page.goto(`/estate/vms/${VMID}`);
    await page
      .getByRole("navigation", { name: "Tabs" })
      .getByRole("link", { name: "Changes" })
      .click();
    await expect(page).toHaveURL(new RegExp(`/estate/vms/${VMID}/changes$`));
    await expect(page.getByLabel("Entity")).toHaveCount(0);
    await expect(
      rows(page).filter({ has: page.locator(`a[href="/plans/${planId}"]`) }),
    ).toHaveCount(3);
    // The same events as step 4 over a wider window: at least those rows.
    expect(await rows(page).count()).toBeGreaterThanOrEqual(filteredCount);
  });

  test("a page of events ends where the next begins, with no repeat", async ({ page }) => {
    await signIn(page);
    // Step 6, through the API: a page size of 2 forces several pages whatever the stack holds.
    const seen = new Set<string>();
    let cursor: string | null = null;
    let pages = 0;
    do {
      const q = new URLSearchParams({ limit: "2" });
      if (cursor) q.set("cursor", cursor);
      const res = await page.request.get(`/api/timeline?${q.toString()}`);
      expect(res.status()).toBe(200);
      const body = (await res.json()) as {
        events: { id: string }[];
        nextCursor: string | null;
      };
      expect(body.events.length).toBeLessThanOrEqual(2);
      for (const e of body.events) {
        expect(seen.has(e.id), `repeated ${e.id}`).toBe(false);
        seen.add(e.id);
      }
      cursor = body.nextCursor;
      pages += 1;
    } while (cursor && pages < 6);
    expect(pages).toBeGreaterThan(1);

    // And in the browser: "Load older" appends rows and never repeats one.
    await page.goto("/timeline?window=all");
    await expect(rows(page).first()).toBeVisible();
    const older = page.getByRole("button", { name: "Load older" });
    if (await older.isVisible()) {
      const before = await rows(page).count();
      await older.click();
      await expect(async () => expect(await rows(page).count()).toBeGreaterThan(before)).toPass();
      // Keyed on the event id: two distinct events may share a time and text.
      const keys = await rows(page).evaluateAll((els) =>
        els.map((e) => e.getAttribute("data-event-id")),
      );
      expect(keys.every((k) => k !== null && k !== "")).toBe(true);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });

  // Spec 099: rows name the action and its parameter, and the search finds a change by that name.
  test("a named snapshot is found by its name, and its rows name the action", async ({ page }) => {
    test.setTimeout(150_000);
    const snap = `e2e-find-${Date.now()}`;
    await signIn(page);
    await page.goto("/estate/vms/9003/snapshots");
    await page.getByLabel("Name", { exact: true }).fill(snap);
    await page.getByRole("button", { name: "Take snapshot" }).click();
    await page.waitForURL(/\/plans\/[^/]+$/);
    const planId = page.url().split("/plans/")[1] ?? "";
    await page.getByRole("button", { name: /^Approve( only| rollback| delete)$/ }).click();
    await expect(page.getByLabel("Plan status: approved")).toBeVisible();
    await page.getByRole("button", { name: "Run now" }).click();
    await expect(page.getByLabel("Plan status: applied")).toBeVisible({ timeout: 40_000 });

    // The search rides the address and matches the parameter; only this snapshot's plan remains,
    // as one row (spec 145).
    await page.goto("/timeline");
    await page.getByLabel("Search").fill(snap);
    await expect(page).toHaveURL(/q=e2e-find-/);
    const mine = page.locator(
      `[data-slot=timeline-row][data-plan-id="${decodeURIComponent(planId)}"]`,
    );
    await expect(mine).toHaveCount(1);
    await expect(rows(page)).toHaveCount(1);

    // Its events name the action and the snapshot, not "a change"; the operator shows by name.
    await mine.getByRole("button").first().click();
    const events = mine.locator("[data-slot=timeline-plan-event]");
    await expect(events.filter({ hasText: `Proposed snapshot "${snap}" of` })).toHaveCount(1);
    await expect(events.filter({ hasText: `Approved snapshot "${snap}" of` })).toHaveCount(1);
    await expect(events.filter({ hasText: `Applied snapshot "${snap}" on` })).toHaveCount(1);
    await expect(mine.locator("[data-slot=actor-tag]").first()).not.toContainText("@");

    // A name that matches nothing says so.
    await page.getByLabel("Search").fill("no-such-change-anywhere");
    await expect(page.getByText(/No changes match/)).toBeVisible();
  });
});
