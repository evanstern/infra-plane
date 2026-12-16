// End-to-end walk of specs/061-log-store/quickstart.md steps 2 to 6, against the demo stack
// (IP_LOGS=fake, IP_LLM_KIND=fake, IP_RUNTIME=fake, IP_CATALOG=fake):
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The fake store holds two days of lines on the demo stacks and VMs: `docker-example-01/shop` logs
// payment-gateway errors, a connection-refused pattern that is new today, and a slow-query pattern
// that rose sixteenfold. The demo model drafts a query from a question without any real model.
import { expect, type Page, test } from "@playwright/test";
import { clickMoreTab } from "./entity-more";

const SHOP = "stack:docker-example-01/shop";

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

test.describe("log store walk", () => {
  test("quickstart 2: a stack and the term error give matching lines, the chart and the native query", async ({
    page,
  }) => {
    await signIn(page, "/estate/reports/logs");
    await expect(page.getByRole("heading", { name: "Logs", exact: true, level: 1 })).toBeVisible();
    await page.getByLabel("Entities").fill(SHOP);
    await page.getByLabel("Terms (all must match)").fill("error");
    await page.getByLabel("Time window").selectOption("24h");
    await page.getByRole("button", { name: "Run", exact: true }).click();
    await expect(page).toHaveURL(/term=error/);
    const log = page.getByRole("log", { name: "Log lines" });
    await expect(log).toContainText("payment gateway timeout");
    await expect(page.getByRole("region", { name: "Lines over time" })).toBeVisible();
    const native = page.getByLabel(/query \(read-only\)/);
    await expect(native).toHaveValue(/error/);
    await expect(native).toHaveJSProperty("readOnly", true);
  });

  test("quickstart 3: a drafted question fills the fields and runs nothing until Run", async ({
    page,
  }) => {
    await signIn(page, "/estate/reports/logs?term=timeout&window=24h");
    await expect(page.getByRole("log", { name: "Log lines" })).toContainText("timeout");
    const reads: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/logs/query")) reads.push(r.url());
    });
    await page.getByLabel("Ask in words").fill("errors from the shop stack in the last hour");
    await page.getByRole("button", { name: "Draft" }).click();
    await expect(page.getByTestId("draft-reading")).toBeVisible();
    await expect(page.getByLabel("Entities")).toHaveValue(SHOP);
    await expect(page.getByLabel("Terms (all must match)")).toHaveValue("error");
    await expect(page.getByLabel("Time window")).toHaveValue("1h");
    expect(reads).toHaveLength(0);
    await page.getByRole("button", { name: "Run", exact: true }).click();
    await expect(page).toHaveURL(/entity=stack%3Adocker-example-01%2Fshop/);
    await expect(page.getByRole("log", { name: "Log lines" })).toContainText("error");
    await expect.poll(() => reads.length).toBeGreaterThan(0);
  });

  test("quickstart 4: New since yesterday lists the new pattern and the rising one", async ({
    page,
  }) => {
    await signIn(page, "/estate/reports/logs");
    await page.getByRole("tab", { name: "New since yesterday" }).click();
    const section = page.getByRole("region", { name: "New since yesterday", exact: true });
    await expect(section.getByText("connection refused to <ip>:<n>")).toBeVisible();
    await expect(section.getByText(/Rising x16/)).toBeVisible();
    await section.getByRole("link", { name: "Query this pattern" }).first().click();
    await expect(page).toHaveURL(/\/estate\/reports\/logs\?.*term=/);
    await expect(page.getByRole("log", { name: "Log lines" })).toContainText("connection refused");
  });

  test("quickstart 5: a VM has a Logs tab on the store, a stack's tab toggles to the runtime", async ({
    page,
  }) => {
    await signIn(page, "/estate/vms/9001");
    // Logs is a VM tab under More (spec 156): the More button then reads "More: Logs".
    await clickMoreTab(page, "Logs");
    await expect(page).toHaveURL(/\/estate\/vms\/9001\/logs$/);
    await expect(
      page.getByRole("navigation", { name: "Tabs" }).getByRole("button", { name: "More: Logs" }),
    ).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("log", { name: "Logs of vm:9001" })).toBeVisible();

    await page.goto(`/estate/stacks/${encodeURIComponent("docker-example-01/shop")}/logs`);
    await expect(page.getByRole("log", { name: /Logs of stack:/ })).toBeVisible();
    await page.getByRole("checkbox", { name: "Live from the runtime" }).check();
    await expect(page.getByRole("log", { name: /Logs of shop-/ })).toBeVisible();
  });

  test("quickstart 6: Settings shows the Logs row with the fake adapter", async ({ page }) => {
    await signIn(page, "/settings");
    const card = page.locator("section", {
      has: page.getByRole("heading", { name: "Logs", level: 2 }),
    });
    await expect(card.last()).toContainText("fake");
    await expect(card.last()).toContainText("FakeQL");
    await expect(card.last()).toContainText("30 days");
  });
});
