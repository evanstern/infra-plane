// End-to-end walk of specs/117-agent-fix-pull-requests (SC8), against the demo stack:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The demo wires the fake forge with the demo repository `example/infra` as the agent
// pull request repository, so no forge is contacted. An agent key opens a draft pull request over
// MCP for an agent run; the run page lists it and the Timeline shows it. Titles are unique so the
// walk does not disturb the others.
import { expect, type Page, test } from "@playwright/test";

const BASE = "http://localhost:8080";
const REPO = "example/infra";

async function signIn(page: Page, returnTo = "/"): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

interface Rpc {
  result?: {
    isError?: boolean;
    structuredContent?: Record<string, unknown>;
    content?: { text?: string }[];
  };
}
async function callTool(key: string, args: unknown): Promise<Rpc> {
  const res = await fetch(`${BASE}/mcp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "forge_open_fix_pr", arguments: args },
    }),
  });
  return (await res.json()) as Rpc;
}

test.describe("agent fix pull requests", () => {
  test("an agent key opens a draft pull request over MCP; the run page and the Timeline show it", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const stamp = Date.now();
    const title = `E2E pin relay image ${stamp}`;

    // A run to attach the pull request to; cancelled again so it does not wait on the walk.
    await signIn(page, "/estate/vms/9003");
    await page.getByRole("button", { name: /^Actions for / }).click();
    await page.getByRole("menuitem", { name: /Check this VM/ }).click();
    await page.waitForURL(/\/agents\/runs\/[^/]+$/);
    const runId = decodeURIComponent(page.url().split("/agents/runs/")[1] ?? "");
    await expect(page.getByRole("heading", { name: /^Check VM /, level: 1 })).toBeVisible();
    await page.getByRole("tab", { name: "About this run" }).click();
    await expect(page.getByRole("list", { name: "Pull requests" })).toHaveCount(0);

    // A key limited to the demo repository.
    await page.goto("/agent-keys");
    const keys = page.locator("#agent-keys");
    await keys.getByLabel("Name", { exact: true }).fill(`fix-pr-e2e-${stamp}`);
    await keys.getByLabel("Pull request repositories (optional)").fill(REPO);
    await keys.getByLabel("Tier", { exact: true }).selectOption("destructive");
    await page.getByRole("button", { name: "Create key" }).click();
    await expect(page.getByText(`Key created: fix-pr-e2e-${stamp}`)).toBeVisible();
    const key = (await keys.locator("code").first().textContent())?.trim() ?? "";
    expect(key.length).toBeGreaterThan(16);
    // The key's row says its state; its pull request repositories are in its Edit dialog.
    const keyRow = page
      .locator("#agent-keys [data-slot=settings-row]")
      .filter({ hasText: `fix-pr-e2e-${stamp}` });
    await keyRow.getByRole("button", { name: `Edit fix-pr-e2e-${stamp}` }).click();
    const editDialog = page.getByRole("dialog");
    await expect(editDialog).toContainText(REPO);
    await editDialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(editDialog).toBeHidden();

    // The tool is refused outside the key's repositories and for a CI path, and opens a draft otherwise.
    const files = [{ path: `docs/e2e-${stamp}.md`, content: "Relay runs image 1.2.3.\n" }];
    const base = { kind: "repin", rationale: "The doc names a floating tag.", runId };
    expect(
      (await callTool(key, { ...base, title, repo: "example/elsewhere", files })).result?.isError,
    ).toBe(true);
    expect(
      (
        await callTool(key, {
          ...base,
          title,
          repo: REPO,
          files: [{ path: ".github/workflows/x.yml", content: "name: x\n" }],
        })
      ).result?.isError,
    ).toBe(true);
    const opened = await callTool(key, { ...base, title, repo: REPO, files });
    expect(opened.result?.isError).toBeFalsy();
    expect(opened.result?.structuredContent).toMatchObject({ repo: REPO, runId });

    // The run page lists it.
    await page.goto(`/agents/runs/${encodeURIComponent(runId)}`);
    await page.getByRole("tab", { name: "About this run" }).click();
    const list = page.getByRole("list", { name: "Pull requests" });
    await expect(list).toContainText(title);
    await expect(list).toContainText(REPO);
    await expect(list).toContainText("repin");

    // The Timeline shows "Pull request opened" with the agent actor.
    await page.goto("/timeline?kind=fix-pr.opened");
    const row = page.locator("[data-slot=timeline-row]").filter({ hasText: title });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("Pull request opened");
    await expect(row.locator("[data-slot=actor-tag]")).toContainText(/agent/i);

    // Clean up: cancel the run so it does not hold the walk's plan.
    await page.goto(`/agents/runs/${encodeURIComponent(runId)}`);
    const cancel = page.getByRole("button", { name: "Cancel run" });
    if (await cancel.isVisible()) await cancel.click();
  });
});
