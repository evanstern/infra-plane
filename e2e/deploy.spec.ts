// End-to-end walk of specs/058-deploy-stack/quickstart.md sections 1 to 5, against the demo stack
// (IP_DEPLOY=fake, IP_DESIRED_STATE=fake, IP_RUNTIME=fake, IP_CATALOG=fake):
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The fake declared source holds two revisions of the shop (4.1.0, then 4.2.0) and of the proxy
// (caddy 2, then 2.7). The demo records one earlier deploy of each stack's first revision at
// start-up. The shop's fake runner succeeds; the proxy's fails after its first event. Nothing runs
// and no host is contacted. The walk changes the stack: it runs once per fresh stack.
import { expect, type Page, test } from "@playwright/test";

const HOST = "docker-example-01";
const stackPath = (stack: string) => `/estate/stacks/${encodeURIComponent(`${HOST}/${stack}`)}`;

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

/** Approves the plan on the page, applies it, and waits for it to be final. */
async function approveAndApply(page: Page): Promise<void> {
  await page.getByRole("button", { name: /^Approve( only| rollback| delete)$/ }).click();
  await expect(page.getByLabel("Plan status: approved")).toBeVisible();
  await page.getByRole("button", { name: "Run now" }).click();
  await expect(page.getByLabel("Plan status: applied")).toBeVisible({ timeout: 40_000 });
}

const history = (page: Page) => page.getByRole("table", { name: "Deploy history" });

test.describe
  .serial("deploy a stack walk", () => {
    test("quickstart 1: Deploy on the shop plans the new revision with its previews and blast radius", async ({
      page,
    }) => {
      test.setTimeout(90_000);
      await signIn(page, stackPath("shop"));
      const deploy = page.getByRole("button", { name: "Deploy shop" });
      await expect(deploy).toContainText("makes a plan");
      await deploy.click();
      await page.waitForURL(/\/plans\/[^/]+$/);
      await expect(
        page.getByRole("heading", { name: "Deploy shop on docker-example-01", level: 1 }),
      ).toBeVisible();
      await expect(page.getByLabel("Plan status: pending")).toBeVisible();

      // The revision pair, deployed then target, is under What it touches.
      await page.getByRole("tab", { name: "What it touches" }).click();
      await expect(page.locator('[data-slot="revision-pair"]')).toHaveText(
        "shop-rev-1 → shop-rev-2",
      );

      // Both previews the demo runner offers are in the tab of the exact change.
      await page.getByRole("tab", { name: "Exactly what will run" }).click();
      const compose = page.getByRole("region", { name: "Compose diff", exact: true });
      await expect(compose).toContainText("registry.example.internal/shop/web:4.1.0");
      await expect(compose).toContainText("registry.example.internal/shop/web:4.2.0");
      const check = page.getByRole("region", { name: "Check-mode diff", exact: true });
      await expect(check).toContainText("registry.example.internal/shop/web:4.2.0");

      // The raw change names the runner's command; the blast radius is listed.
      await expect(page.locator('[data-slot="raw-command"]')).toContainText(
        "demo-runner deploy docker-example-01/shop at shop-rev-2",
      );
      await page.getByRole("tab", { name: "What it touches" }).click();
      await expect(page.locator('[data-slot="blast-radius"]')).toBeVisible();
    });

    test("quickstart 2: approve and apply stream the runner's events; the plan ends succeeded", async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await signIn(page, stackPath("shop"));
      await page.getByRole("button", { name: "Deploy shop" }).click();
      await page.waitForURL(/\/plans\/[^/]+$/);
      await approveAndApply(page);
      const log = page.getByRole("log");
      await expect(log).toContainText("TASK [pull images]");
      await expect(log).toContainText("web is up");
      await expect(log).toContainText("worker is up");
      await expect(page.getByText("outcome: succeeded")).toBeVisible();
      await expect(page.getByRole("heading", { name: "Outcome" })).toBeVisible();

      // A second Deploy finds nothing to do: the header says so.
      await page.goto(stackPath("shop"));
      await expect(page.getByText("Deploy: up to date")).toBeVisible();
      await expect(page.getByRole("button", { name: "Deploy shop" })).toHaveCount(0);
    });

    test("quickstart 3: the Changes tab lists both deploys; the earlier one offers Roll back to this", async ({
      page,
    }) => {
      test.setTimeout(90_000);
      await signIn(page, `${stackPath("shop")}/changes`);
      const rows = history(page).getByRole("row");
      // The header, then the newest first.
      await expect(rows).toHaveCount(3);
      await expect(rows.nth(1)).toContainText("shop-rev-2");
      await expect(rows.nth(1)).toContainText("current");
      await expect(rows.nth(1).locator('[data-state="succeeded"]')).toBeVisible();
      await expect(rows.nth(1).getByRole("button")).toHaveCount(0);
      await expect(rows.nth(2)).toContainText("shop-rev-1");
      await expect(
        rows.nth(2).getByRole("button", { name: "Roll back to shop-rev-1", exact: true }),
      ).toBeVisible();
    });

    test("quickstart 4: Roll back plans, approves and applies a rollback, recorded as kind rollback", async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await signIn(page, `${stackPath("shop")}/changes`);
      await history(page)
        .getByRole("button", { name: "Roll back to shop-rev-1", exact: true })
        .click();
      await page.waitForURL(/\/plans\/[^/]+$/);
      await expect(
        page.getByRole("heading", {
          name: "Roll shop back on docker-example-01",
          level: 1,
        }),
      ).toBeVisible();
      await page.getByRole("tab", { name: "What it touches" }).click();
      await expect(page.locator('[data-slot="revision-pair"]')).toHaveText(
        "shop-rev-2 → shop-rev-1",
      );
      await approveAndApply(page);
      await expect(page.getByText("outcome: succeeded")).toBeVisible();

      await page.goto(`${stackPath("shop")}/changes`);
      const rows = history(page).getByRole("row");
      await expect(rows).toHaveCount(4);
      await expect(rows.nth(1)).toContainText("rollback");
      await expect(rows.nth(1)).toContainText("shop-rev-1");
      await expect(rows.nth(1)).toContainText("current");
    });

    test("quickstart 5: a failing runner ends the deploy failed, and the Inbox shows deploy.failed", async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await signIn(page, stackPath("proxy"));
      await page.getByRole("button", { name: "Deploy proxy" }).click();
      await page.waitForURL(/\/plans\/[^/]+$/);
      await approveAndApply(page);
      await expect(page.getByText("outcome: failed")).toBeVisible();
      await expect(page.getByRole("log")).toContainText("the web service did not become healthy");

      await page.goto("/inbox");
      const row = page.locator('a[href^="/inbox/deploy.failed"]');
      await expect(row).toHaveCount(1);
      await expect(row).toContainText("Deploy of proxy failed");
      await row.click();
      const detail = page.getByRole("article", { name: /Deploy of proxy failed/ });
      await expect(detail).toBeVisible();
      await expect(
        detail.getByRole("link", { name: "Open the deploy plan", exact: true }),
      ).toBeVisible();
      await expect(
        detail.getByRole("list", { name: "Last runner events", exact: true }),
      ).toContainText("the web service did not become healthy");
    });
  });
