// End-to-end walk of specs/113-authorization (SC2-SC4), against the demo stack, which runs the
// Cedar engine with three people from the fake issuer: the operator (owner), a viewer on all, and
// a media operator scoped to the shop stack:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The walk only reads, or asks for changes that are refused, so it leaves the estate alone.
import { expect, type Page, test } from "@playwright/test";

/** Signs in as a fake issuer user by adding login_hint to the authorize redirect. */
async function signInAs(page: Page, email: string, returnTo = "/estate"): Promise<void> {
  await page.route("**/authorize*", async (route) => {
    const url = new URL(route.request().url());
    url.searchParams.set("login_hint", email);
    await route.continue({ url: url.toString() });
  });
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
  await page.unroute("**/authorize*");
}

async function me(page: Page): Promise<{ engine: string; settings: boolean; canChange: boolean }> {
  const res = await page.request.get("/api/authz/me");
  expect(res.status()).toBe(200);
  return (await res.json()) as { engine: string; settings: boolean; canChange: boolean };
}

test.describe("authorization", () => {
  test("the owner manages Settings and sees People and access", async ({ page }) => {
    await signInAs(page, "operator@example.internal", "/settings");
    expect(await me(page)).toMatchObject({ engine: "cedar", settings: true });
    const section = page.locator("[data-slot=people-access]");
    await expect(section.getByRole("heading", { name: "People and access" })).toBeVisible();
    await expect(section.getByText("fake-viewer")).toBeVisible();
    await expect(section.getByText("stack:docker-example-01/shop")).toBeVisible();

    // The check-access form asks without doing: the viewer may read but not change.
    const form = section.getByRole("form", { name: "Check access" });
    await form.getByLabel("Principal id").fill("fake-viewer");
    await form.getByLabel("May they").selectOption("change");
    await form.getByRole("button", { name: "Check access" }).click();
    await expect(form.locator("[data-slot=check-result]")).toContainText("Denied");
    await form.getByLabel("May they").selectOption("read");
    await form.getByRole("button", { name: "Check access" }).click();
    await expect(form.locator("[data-slot=check-result]")).toContainText("Allowed");
  });

  test("SC2: the viewer reads everything and changes nothing", async ({ page }) => {
    await signInAs(page, "viewer@example.internal");
    await expect(page.getByRole("heading", { name: "Estate" })).toBeVisible();
    const inventory = await page.request.get("/api/inventory");
    expect(inventory.status()).toBe(200);
    const vms = ((await inventory.json()) as { vms: { vmid: number }[] }).vms;
    expect(vms.length).toBeGreaterThan(3);

    // Settings are for owners: the page says so and offers none of them.
    expect((await me(page)).settings).toBe(false);
    await page.goto("/settings");
    await expect(page.locator("[data-slot=settings-owner-only]")).toBeVisible();
    await expect(page.locator("[data-slot=people-access]")).toHaveCount(0);
    expect((await page.request.get("/api/authz")).status()).toBe(403);

    // A change is refused, in words, and no plan is made.
    await page.goto("/estate/vms/9003/snapshots");
    await page.getByLabel("Name", { exact: true }).fill(`e2e-viewer-${Date.now()}`);
    await page.getByRole("button", { name: "Take snapshot" }).click();
    await expect(page.getByRole("alert").first()).toBeVisible();
    await expect(page).toHaveURL(/\/estate\/vms\/9003\/snapshots/);
  });

  test("SC3: the scoped operator sees only the shop stack and changes nothing outside it", async ({
    page,
  }) => {
    await signInAs(page, "media@example.internal");
    expect((await me(page)).canChange).toBe(true);
    expect((await me(page)).settings).toBe(false);

    // Lists are filtered to what the binding covers.
    const hosts = (await (await page.request.get("/api/runtime/hosts")).json()) as {
      name: string;
      stacks: { name: string }[];
    }[];
    const stacks = hosts.flatMap((h) => h.stacks.map((s) => `${h.name}/${s.name}`));
    expect(stacks).toEqual(["docker-example-01/shop"]);
    const inventory = (await (await page.request.get("/api/inventory")).json()) as {
      vms: { vmid: number }[];
    };
    expect(inventory.vms.map((v) => v.vmid)).not.toContain(9003);

    // A change outside the scope is refused.
    await page.goto("/estate/vms/9003/snapshots");
    await page.getByLabel("Name", { exact: true }).fill(`e2e-media-${Date.now()}`);
    await page.getByRole("button", { name: "Take snapshot" }).click();
    await expect(page.getByRole("alert").first()).toBeVisible();
    await expect(page).toHaveURL(/\/estate\/vms\/9003\/snapshots/);
  });

  test("SC4: the audit log records the denials, and an agent key starts read-only", async ({
    page,
  }) => {
    await signInAs(page, "operator@example.internal", "/audit");
    await expect(page.getByRole("heading", { name: "Audit", level: 1 })).toBeVisible();
    await expect(page.getByText("authz.denied").first()).toBeVisible();

    await page.goto("/agent-keys");
    const name = `e2e-authz-${Date.now()}`;
    await expect(page.getByLabel("Tier", { exact: true })).toHaveValue("read-only");
    await page.getByLabel("Name", { exact: true }).fill(name);
    await page.getByRole("button", { name: "Create key" }).click();
    await expect(page.getByText(`Key created: ${name}`)).toBeVisible();
    const key = (await page.locator("code").first().textContent())?.trim() ?? "";
    const res = await fetch("http://localhost:8080/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    const tools = (
      (await res.json()) as { result: { tools: { name: string }[] } }
    ).result.tools.map((t) => t.name);
    expect(tools).not.toContain("plan_change");
    expect(tools).not.toContain("apply_change");
    expect(tools.length).toBeGreaterThan(0);
    await page
      .getByRole("row", { name: new RegExp(name) })
      .getByRole("button", { name: "Revoke" })
      .click();
  });
});
