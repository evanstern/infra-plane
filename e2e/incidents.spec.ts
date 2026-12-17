// End-to-end walk of specs/066-incidents (user stories 1 and 2), against the demo stack:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The demo offers "Declare incident" on a critical alert group after one minute
// (IP_INCIDENT_SUGGEST_AFTER_MINUTES=1) and files postmortems in a fake knowledge store
// (IP_INCIDENT_KNOWLEDGE_STORE=fake); the scripted demo model drafts the postmortem. The walk
// leaves the stack as it found it: the alert resolved and the incident resolved (nothing open).
import { expect, type Page, test } from "@playwright/test";

const AUTH = { authorization: "Bearer demo-token" };
// Unique per run, so a second walk on the same stack still finds its own incident.
const TITLE = `Proxy down on the demo VM ${Date.now().toString(36)}`;

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

const alert = (status: "firing" | "resolved") => ({
  alerts: [
    {
      id: "e2e-incident-proxy",
      name: "Proxy down",
      status,
      severity: "critical",
      entity: "vm:9002",
      summary: "The proxy does not answer on the demo VM",
    },
  ],
});

const groupLink = (page: Page) =>
  page.locator('a[href^="/inbox/alert.group%3A"]', { hasText: "Proxy down" });

const badge = (page: Page, state: string) =>
  page.getByRole("article").locator(`[data-family="Incident"][data-state="${state}"]`);

test.describe("incidents walk", () => {
  test("declare from a suggested alert group, acknowledge, resolve, edit and file the draft", async ({
    page,
  }) => {
    test.setTimeout(240_000);

    // A critical alert opens an alert group in the Inbox.
    const fired = await page.request.post("/api/alerts/intake/demo", {
      headers: AUTH,
      data: alert("firing"),
    });
    expect(fired.status()).toBe(202);
    await signIn(page, "/inbox");
    const row = groupLink(page);
    await expect(row).toBeVisible();
    const href = (await row.getAttribute("href")) ?? "";
    const itemId = decodeURIComponent(href.replace("/inbox/", ""));

    // After the threshold the item offers "Declare incident" (D3). Nothing declares it for us.
    await expect
      .poll(
        async () => {
          const res = await page.request.get(`/api/inbox/${encodeURIComponent(itemId)}`);
          const body = (await res.json()) as { item?: { secondary?: { label: string } | null } };
          return body.item?.secondary?.label ?? null;
        },
        { timeout: 120_000, intervals: [5_000] },
      )
      .toBe("Declare incident");

    // Declare it from the item: the dialog names what it groups before anything is written.
    await page.goto(href);
    await page.getByRole("button", { name: "Declare incident" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(/under a new incident/)).toBeVisible();
    await dialog.getByLabel("Title").fill(TITLE);
    await dialog.getByRole("button", { name: "Declare", exact: true }).click();
    await page.waitForURL(/\/incidents\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
    await expect(badge(page, "open")).toBeVisible();
    // Members are behind a link on the Evidence tab.
    await page.getByRole("tab", { name: "Evidence" }).click();
    await page.getByRole("button", { name: "Change what belongs to this incident" }).click();
    const members = page.getByRole("dialog").getByRole("list", { name: "Members" });
    await expect(members).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
    await page.getByRole("tab", { name: "What happened" }).click();

    // The alert group's own item is gone; the incident's item carries it under Cannot wait.
    await page.goto("/inbox");
    await expect(
      page.locator('a[href^="/inbox/incident.open%3A"]', { hasText: TITLE }),
    ).toBeVisible();
    await expect(groupLink(page)).toHaveCount(0);

    // Acknowledge with a note, then add another note.
    await page.locator('a[href^="/inbox/incident.open%3A"]', { hasText: TITLE }).click();
    await page.getByRole("link", { name: "Acknowledge", exact: true }).click();
    const ack = page.getByRole("form", { name: "Acknowledge" });
    await ack.getByLabel("Note (optional)").fill("Looking at the proxy now");
    await ack.getByRole("button", { name: "Acknowledge incident" }).click();
    await expect(badge(page, "acknowledged")).toBeVisible();
    await page.getByRole("textbox", { name: "Add a note" }).fill("Restarted the proxy unit");
    await page.getByRole("button", { name: "Add note" }).click();
    // Notes are entries of What happened, in order with the other events.
    const timeline = page.getByRole("region", { name: "Incident timeline" });
    await expect(timeline).toContainText("Restarted the proxy unit");
    await expect(timeline).toContainText("Looking at the proxy now");

    // Resolve: the draft is written and appears with its cited sections.
    await page.getByRole("button", { name: "Resolve", exact: true }).click();
    await page.getByRole("textbox", { name: "Resolution" }).fill("The proxy unit was restarted.");
    await page.getByRole("button", { name: "Resolve incident" }).click();
    await expect(badge(page, "resolved")).toBeVisible();
    await expect(page.locator("[data-slot=incident-sentence]")).toContainText(
      "The proxy unit was restarted.",
    );
    await page.getByRole("tab", { name: "Postmortem" }).click();
    const draft = page.getByRole("form", { name: "Postmortem draft" });
    await expect(draft).toBeVisible({ timeout: 45_000 });
    await expect(page.getByRole("list", { name: "Sources" })).toBeVisible();

    // Edit one section, save, and file: the page shows the knowledge store URN.
    await draft.getByLabel("Summary").fill("The proxy stopped answering and was restarted. [S1]");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Draft saved.")).toBeVisible();
    await page.getByRole("button", { name: "File postmortem", exact: true }).click();
    const preview = page.getByRole("region", { name: "File postmortem" });
    await expect(preview).toContainText("urn:infra-plane:postmortem:");
    await preview.getByRole("button", { name: "File it" }).click();
    await expect(page.locator("[data-slot=postmortem-filed]")).toContainText(
      "urn:infra-plane:postmortem:",
    );

    // The Timeline shows the incident as one group.
    await page.goto("/timeline?kind=incident");
    const group = page.locator("[data-slot=timeline-incident-group]", { hasText: TITLE });
    await expect(group).toBeVisible();
    await expect(group.getByRole("link", { name: TITLE, exact: true })).toHaveAttribute(
      "href",
      /\/incidents\/[0-9a-f-]{36}$/,
    );

    // Leave the stack as it was: the alert resolves.
    const resolved = await page.request.post("/api/alerts/intake/demo", {
      headers: AUTH,
      data: alert("resolved"),
    });
    expect(resolved.status()).toBe(202);
  });
});
