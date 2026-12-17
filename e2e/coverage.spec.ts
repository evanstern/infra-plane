// End-to-end walk of specs/046-entity-pages-coverage/quickstart.md sections 2, 4 and 5, against the
// demo stack (IP_CATALOG=fake: three services placed on the fake runtime's stacks):
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The edit in section 5 changes the in-memory demo catalog, so the walk is serial.
import { expect, type Page, test } from "@playwright/test";

async function signIn(page: Page, returnTo = "/"): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

test.describe.configure({ mode: "serial" });

test.describe("service pages and the coverage matrix", () => {
  test("quickstart 2 and 3: Estate shows each service against the columns, and the gaps list when narrow", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, "/estate");
    const matrix = page.getByRole("table", { name: "Service coverage" });
    await expect(matrix).toBeVisible();
    for (const column of [
      "Backed up",
      "Restore-tested",
      "Documented",
      "Image-pinned",
      "Log-capped",
    ]) {
      await expect(matrix.getByRole("columnheader", { name: column })).toBeVisible();
    }
    for (const service of ["The shop", "Edge proxy", "Scratch tool"]) {
      await expect(matrix.getByRole("rowheader", { name: service })).toBeVisible();
    }
    // The scratch tool's image is `:latest`: a gap under Image-pinned.
    await expect(matrix.getByRole("link", { name: /^Image-pinned: Unpinned/ })).toHaveCount(1);
    // The shop's worker has no log cap: a gap under Log-capped.
    await expect(matrix.getByRole("link", { name: /^Log-capped: Uncapped/ })).toHaveCount(1);
    // The proxy expects no backup: not applicable, with its reason in the name.
    await expect(
      matrix.getByRole("link", { name: /^Backed up: Not applicable \(Stateless/ }),
    ).toBeVisible();
    // The node and VM list stays below the matrix.
    await expect(page.getByRole("heading", { name: "Nodes and VMs" })).toBeVisible();

    // Under 700 px the matrix gives way to the gaps list.
    await page.setViewportSize({ width: 390, height: 800 });
    await expect(matrix).toBeHidden();
    const gaps = page.getByRole("list", { name: "Coverage gaps" });
    await expect(gaps).toBeVisible();
    await expect(gaps.getByRole("listitem").filter({ hasText: "Scratch tool" })).toContainText(
      "Image-pinned",
    );
  });

  test("quickstart 4: a service page has tabs with content only, and a breadcrumb to its stack", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, "/estate");
    await page
      .getByRole("table", { name: "Service coverage" })
      .getByRole("link", { name: "Scratch tool" })
      .click();
    await expect(page.getByRole("heading", { name: "scratch", level: 1 })).toBeVisible();
    const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(crumbs.getByRole("link", { name: "ungrouped" })).toBeVisible();
    const tabs = page.getByRole("navigation", { name: "Tabs" });
    await expect(tabs.getByRole("link", { name: "Overview" })).toBeVisible();
    await expect(tabs.getByRole("link", { name: "Changes" })).toBeVisible();
    // The scratch tool lists no documents: no Docs tab, so Docs is not under More either.
    await expect(tabs.getByRole("link", { name: "Docs" })).toHaveCount(0);
    const more = tabs.getByRole("button", { name: /^More/ });
    if ((await more.count()) > 0) {
      await more.click();
      await expect(page.getByRole("menuitem", { name: "Docs", exact: true })).toHaveCount(0);
      await page.keyboard.press("Escape");
    }
    await expect(page.getByText("A throwaway tool run by hand")).toBeVisible();
  });

  test("quickstart 5: editing saves and is audited; a stale second save is refused as a conflict", async ({
    page,
    context,
  }) => {
    test.setTimeout(120_000);
    await signIn(page, "/estate/services/scratch");
    await expect(page.getByRole("heading", { name: "scratch", level: 1 })).toBeVisible();

    // A second editor opens the same version.
    const other = await context.newPage();
    await other.goto("/estate/services/scratch");
    await other.getByRole("button", { name: "Edit facts" }).click();
    await other.getByLabel("Purpose").fill("Changed by the second editor.");

    // The first editor saves.
    const purpose = `A throwaway tool, edited ${Date.now()}.`;
    await page.getByRole("button", { name: "Edit facts" }).click();
    await page.getByLabel("Purpose").fill(purpose);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText(purpose)).toBeVisible();

    // The write is in the audit log.
    await page.goto("/audit");
    await expect(page.getByRole("row").filter({ hasText: "catalog.put" }).first()).toBeVisible();

    // The second editor's save is stale: refused, with the stored entry shown and the edit kept.
    await other.getByRole("button", { name: "Save" }).click();
    const alert = other.getByRole("alert").filter({ hasText: "Someone else saved this service" });
    await expect(alert).toBeVisible();
    await expect(alert).toContainText(purpose);
    await expect(other.getByLabel("Purpose")).toHaveValue("Changed by the second editor.");
    await other.close();
  });

  test("Add a service creates an entry and opens its page", async ({ page }) => {
    test.setTimeout(90_000);
    await signIn(page, "/estate");
    await page.getByRole("link", { name: "Add a service" }).click();
    await expect(page.getByRole("heading", { name: "Add a service", level: 1 })).toBeVisible();
    const name = `e2e-${Date.now() % 100000}`;
    await page.getByLabel("Name", { exact: true }).fill(name);
    await page.getByLabel("Purpose").fill("Made by the end-to-end walk.");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
    await expect(page.getByText("Made by the end-to-end walk.")).toBeVisible();
  });
});
