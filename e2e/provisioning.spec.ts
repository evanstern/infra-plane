// End-to-end walk of specs/076-provision-via-iac/quickstart.md steps 1 to 3, against the demo stack
// (IP_IAC=fake, IP_HYPERVISOR=fake, IP_PROVISIONING_CONTROL_PORT=9510):
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The fake forge holds the pull request and the fake IaC runner plans and applies it; nothing runs
// and no host, forge or backend is contacted. The demo control port stands in for the forge's merge
// button (the real flow merges on the forge). The VM name and the schedule title are unique per
// run, and the pull request number is read from the page, never assumed.
import { expect, type Page, test } from "@playwright/test";

const RUN = Date.now().toString(36);
const NAME = `e2e-vm-${RUN}`;
const TITLE = `E2E vm proposals ${RUN}`;
const CONTROL = `http://127.0.0.1:${process.env.IP_PROVISIONING_CONTROL_PORT ?? "9510"}`;

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

interface Proposal {
  id: string;
  name: string;
  state: string;
  applyPlanId: string | null;
  pr: { number: number; url: string };
}

const proposalOf = async (page: Page): Promise<Proposal | undefined> => {
  const res = await page.request.get("/api/vm-proposals");
  const body = (await res.json()) as { proposals: Proposal[] };
  return body.proposals.find((p) => p.name === NAME);
};

test.describe
  .serial("provisioning walk", () => {
    let prNumber = 0;

    test("quickstart 1: a node page offers New VM; the preview shows the plan, the file and the cloud-init; confirming opens a draft PR", async ({
      page,
    }) => {
      test.setTimeout(120_000);
      // node-b: the Q&A walks ask about node-a, so the walk keeps its VM off that node.
      await signIn(page, "/estate/nodes/node-b");
      await page.getByRole("link", { name: "New VM", exact: true }).first().click();
      await expect(page).toHaveURL(/\/provision/);

      const form = page.getByRole("form", { name: "New VM" });
      await expect(form).toBeVisible();
      await form.getByLabel("Name", { exact: true }).fill(NAME);
      await form.getByLabel("Node", { exact: true }).selectOption("node-b");
      await form.getByLabel("Template", { exact: true }).selectOption("demo-template");
      await form.getByLabel("Cores", { exact: true }).fill("2");
      await form.getByLabel("Memory (MiB)", { exact: true }).fill("2048");
      await form.getByRole("button", { name: "Preview", exact: true }).click();

      const preview = page.getByRole("region", { name: "Preview", exact: true });
      await expect(preview).toBeVisible();
      await expect(preview.locator("[data-slot=plan-counts]")).toContainText("1 to add");
      await expect(preview.locator("[data-slot=rendered-file]")).toContainText(NAME);
      await expect(preview.locator("[data-slot=cloud-init]")).toBeVisible();
      // A secret is only a reference in the preview, never a value.
      await expect(preview).not.toContainText("BEGIN");

      await preview.getByRole("button", { name: "Open draft PR", exact: true }).click();
      const card = page.locator("[data-slot=propose-card]");
      await expect(card.locator("[data-slot=confirmation]")).toBeVisible();
      await card.getByRole("button", { name: "Confirm", exact: true }).click();
      await expect(card.locator("[data-slot=confirmation-settled]")).toBeVisible();

      await expect.poll(async () => (await proposalOf(page))?.state).toBe("open");
      prNumber = (await proposalOf(page))?.pr.number ?? 0;
      expect(prNumber).toBeGreaterThan(0);
    });

    test("quickstart 2: the Inbox shows the proposal with its pull request, and the Timeline records it", async ({
      page,
    }) => {
      await signIn(page, "/inbox");
      const proposal = await proposalOf(page);
      expect(proposal).toBeDefined();
      const row = page.locator(`a[href^="/inbox/vm.proposal"]`).filter({ hasText: NAME });
      await expect(row).toBeVisible();
      await row.click();
      // Other items (image updates) also offer "Review pull request", so find this proposal's own
      // link by its pull request's address.
      await expect(
        page
          .getByRole("link", { name: /Review pull request/ })
          .and(page.locator(`a[href="${proposal?.pr.url ?? ""}"]`))
          .first(),
      ).toBeVisible();

      const res = await page.request.get("/api/timeline");
      const events = ((await res.json()) as { events: { kind: string }[] }).events;
      expect(events.map((e) => e.kind)).toContain("vm.proposed");
    });

    test("quickstart 3: after the merge, Plan apply, approve and apply create the VM", async ({
      page,
    }) => {
      test.setTimeout(150_000);
      const merged = await page.request.post(`${CONTROL}/pulls/${prNumber}/merge`);
      expect(merged.ok()).toBe(true);

      await signIn(page, "/agents#schedules");
      await page.getByRole("button", { name: "New schedule" }).click();
      const form = page.getByRole("form", { name: "New schedule" });
      await form.getByLabel("Title").fill(TITLE);
      await form.getByLabel("Job").selectOption("vm-proposals.read");
      await form.getByLabel("Every", { exact: true }).fill("1");
      await form.getByLabel("Unit").selectOption("days");
      await form.getByRole("button", { name: "Create schedule" }).click();
      const row = page
        .getByRole("list", { name: "Schedules" })
        .getByRole("listitem")
        .filter({ has: page.getByRole("heading", { name: TITLE }) });
      await expect(row).toBeVisible();
      await row.getByRole("button", { name: /^Run now/ }).click();
      await expect
        .poll(async () => (await proposalOf(page))?.state, { timeout: 60_000 })
        .toBe("merged");

      const proposal = await proposalOf(page);
      await page.goto(`/estate/vms/proposals/${encodeURIComponent(proposal?.id ?? "")}`);
      await page.getByRole("button", { name: "Plan apply", exact: true }).click();
      await expect(page).toHaveURL(/\/plans\//);

      await page.getByRole("button", { name: /^Approve( only| rollback| delete)$/ }).click();
      await expect(page.getByLabel("Plan status: approved")).toBeVisible();
      await page.getByRole("button", { name: "Run now", exact: true }).click();
      await expect(page.getByLabel("Plan status: applied")).toBeVisible({ timeout: 40_000 });

      await expect.poll(async () => (await proposalOf(page))?.state).toBe("provisioned");
      const inventory = await page.request.get("/api/inventory");
      expect(JSON.stringify(await inventory.json())).toContain(NAME);

      const res = await page.request.get("/api/timeline");
      const events = ((await res.json()) as { events: { kind: string }[] }).events;
      expect(events.map((e) => e.kind)).toContain("iac.applied");
    });
  });
