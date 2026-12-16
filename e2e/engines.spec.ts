// End-to-end walk of the context engines in the Estate (specs/082-context-engines-estate), against
// the demo stack:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The demo stack runs the fake model and the fake sources (IP_LLM_KIND=fake, IP_FAKE_SOURCE=true):
// the scripted document source `docs` stands in for Akashic (adapter akashic) and the personal
// notes are served by an in-process fake MCP server (adapter source-mcp). Two engines, two
// adapters. Built-in sources (hypervisor, history, backups, ...) get no row. CI only.
import { expect, type Page, test } from "@playwright/test";

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

test.describe("context engines", () => {
  test.setTimeout(120_000);

  test("the tree group and the list show both demo engines, and no built-in source", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, "/estate/engines");
    await expect(page.getByRole("heading", { name: "Context engines", level: 1 })).toBeVisible();
    await expect(
      page.getByText("2 engines, 2 adapters. Every question searches all of them."),
    ).toBeVisible();

    // The tree: a Context engines group with one row per engine.
    const tree = page.getByRole("tree", { name: "Estate" });
    await expect(tree.getByRole("treeitem", { name: /^Context engines/ })).toBeVisible();
    await expect(tree.getByRole("treeitem", { name: /^docs/ })).toBeVisible();
    await expect(tree.getByRole("treeitem", { name: /^notes, personal/ })).toBeVisible();
    await expect(tree.getByRole("treeitem", { name: /^hypervisor/ })).toHaveCount(0);

    // The list: a row per engine with the adapter, the state and the columns of SPEC 7.4.
    const table = page.getByRole("table", { name: "Context engines" });
    await expect(table.getByRole("columnheader")).toHaveText([
      "Engine",
      "Adapter",
      "State",
      "Last search latency",
      "Versions",
      "Citations, 7 days",
      "Needs you",
    ]);
    const docs = table.locator("[data-slot=engine-row][data-engine=docs]");
    const notes = table.locator("[data-slot=engine-row][data-engine=notes]");
    await expect(docs).toContainText("akashic");
    await expect(notes).toContainText("source-mcp");
    await expect(notes).toContainText("personal");
    await expect(notes).toContainText("as indexed");
    await expect(notes).toContainText("nothing");
    await expect(table.locator("[data-slot=engine-row]")).toHaveCount(2);
  });

  test("an answer's Sources line links to the engine, whose Overview reports its capabilities", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, "/ask");
    // Fill again until the page has hydrated and the composer holds the question.
    const ask = page.getByRole("button", { name: "Ask", exact: true });
    await expect(async () => {
      await page.getByLabel("Ask a question").fill("Where is my spare disk kept?");
      await expect(ask).toBeEnabled({ timeout: 1_000 });
    }).toPass({ timeout: 30_000 });
    await ask.click();
    const turn = page.locator("[data-slot=turn]").first();
    await expect(turn).toHaveAttribute("data-status", "done", { timeout: 40_000 });
    await turn.locator("[data-slot=sources-searched] a", { hasText: "notes" }).click();
    await expect(page).toHaveURL(/\/estate\/engines\/notes$/);

    // The header: breadcrumb, name in mono, the Engine pill and the personal tag, and the brief's
    // sentence, which names what the entity is (a context engine).
    const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(crumbs).toContainText("Estate");
    await expect(crumbs).toContainText("Context engines");
    await expect(page.getByRole("heading", { name: "notes", level: 1 })).toBeVisible();
    await expect(page.locator("[data-slot=head-sentence]")).toContainText(/context engine/i);
    await expect(page.locator("[data-slot=personal-tag]").first()).toBeVisible();
    // The question searched it, so it is no longer "not searched yet".
    await expect(
      page.locator("[data-slot=status-badge]", { hasText: "reachable" }).first(),
    ).toBeVisible();

    // The Overview, in SPEC order: Engine, At a glance, What this engine reports.
    await expect(page.locator("[data-slot=engine-facts]")).toContainText("A label only");
    await expect(page.locator("[data-slot=engine-facts]")).toContainText(
      "Outside the estate. infra-plane sees only its endpoint.",
    );
    await expect(page.locator("[data-slot=engine-glance]")).toContainText(
      "This engine does not report its corpus.",
    );
    const rows = page.locator("[data-slot=capability-row]");
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText("Search");
    await expect(rows.nth(1)).toContainText("Fetch");
    await expect(rows.nth(2)).toContainText("Versions");
    await expect(rows.nth(2)).toContainText("in part");

    // No URL, token or header on the engine's screen.
    const text = (await page.locator("main").innerText()).toLowerCase();
    expect(text).not.toMatch(/https?:\/\//);
    expect(text).not.toMatch(/bearer|authorization/);
  });

  test("Settings links to the engines and lists no source", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, "/settings?open=context-engines");
    await expect(page.getByText("Context engines are now in the Estate.")).toBeVisible();
    await expect(page.getByRole("table", { name: "Configured sources" })).toHaveCount(0);
    await page.getByRole("link", { name: "Open the context engines" }).click();
    await expect(page).toHaveURL(/\/estate\/engines$/);
  });

  test("at 390 px the list is stacked rows with labels and the page's tabs are the menu button", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, "/estate/engines");
    await expect(page.getByRole("heading", { name: "Context engines", level: 1 })).toBeVisible();

    // The table is hidden; the stack shows a card per engine, each cell under its column label.
    await expect(page.locator("[data-view=table]")).toBeHidden();
    const cards = page.locator("[data-slot=engine-card]");
    await expect(cards).toHaveCount(2);
    const notes = page.locator("[data-slot=engine-card][data-engine=notes]");
    for (const label of [
      "Adapter",
      "State",
      "Last search latency",
      "Versions",
      "Citations, 7 days",
      "Needs you",
    ]) {
      await expect(notes.locator("dt", { hasText: label })).toBeVisible();
    }
    // Nothing scrolls sideways.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    // The engine page: the tab list is replaced by the menu button.
    await notes.getByRole("link", { name: "notes" }).click();
    await expect(page).toHaveURL(/\/estate\/engines\/notes$/);
    await expect(page.getByRole("navigation", { name: "Tabs" })).toBeHidden();
    const menu = page.getByRole("button", { name: /^Section: Overview/ });
    await expect(menu).toBeVisible();
    await menu.click();
    await expect(page.getByRole("menuitemradio", { name: "Overview" })).toBeVisible();
    await expect(page.getByRole("menuitemradio", { name: "Retrieval" })).toBeVisible();
  });

  // Try a search (specs/083-engine-try-a-search): one query to one engine, a fetch on a hit.
  test("Try a search runs one query on the notes engine and fetches a hit", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, "/estate/engines/notes");
    const card = page.locator("[data-slot=try-a-search]");
    await expect(card).toBeVisible();
    // The card is the first section of the Overview, above the engine facts.
    const slots = await page
      .locator("main [data-slot=try-a-search], main [data-slot=engine-facts]")
      .evaluateAll((els) => els.map((e) => e.getAttribute("data-slot")));
    expect(slots).toEqual(["try-a-search", "engine-facts"]);

    // Fill again until the page has hydrated and the field holds the query; Enter submits.
    const field = card.getByLabel("Search notes");
    await expect(async () => {
      await field.fill("spare disk");
      await expect(card.getByRole("button", { name: "Search", exact: true })).toBeEnabled({
        timeout: 1_000,
      });
    }).toPass({ timeout: 30_000 });
    await field.press("Enter");

    const rows = card.locator("[data-slot=hit-row]");
    await expect(rows.first()).toBeVisible({ timeout: 20_000 });
    await expect(rows.first()).toContainText("on fetch");
    await expect(card.getByRole("status")).toContainText(
      "In an answer these hits are fused with the other engines' results.",
    );

    // Fetch a hit: its version replaces "on fetch" and its text shows as quoted source text.
    await rows
      .first()
      .getByRole("button", { name: /^Fetch/ })
      .click();
    const item = card.locator("[data-slot=fetched-item]");
    await expect(item).toBeVisible({ timeout: 20_000 });
    await expect(item.locator("blockquote pre")).not.toBeEmpty();
    await expect(rows.first()).not.toContainText("on fetch");

    // No URL of the engine's own endpoint, token or header anywhere on the card.
    const text = (await card.innerText()).toLowerCase();
    expect(text).not.toMatch(/bearer|authorization/);

    // The search counted as an engine call: the state is no longer "not searched yet".
    await expect(
      page.locator("[data-slot=status-badge]", { hasText: "reachable" }).first(),
    ).toBeVisible();
  });

  test("at 390 px the hits are stacked with their column labels and nothing scrolls sideways", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, "/estate/engines/notes");
    const card = page.locator("[data-slot=try-a-search]");
    const field = card.getByLabel("Search notes");
    await expect(async () => {
      await field.fill("spare disk");
      await expect(card.getByRole("button", { name: "Search", exact: true })).toBeEnabled({
        timeout: 1_000,
      });
    }).toPass({ timeout: 30_000 });
    await field.press("Enter");
    const row = card.locator("[data-slot=hit-row]").first();
    await expect(row).toBeVisible({ timeout: 20_000 });
    // The header row is hidden; each cell is a block that shows its label before its value.
    await expect(card.locator("thead")).toBeHidden();
    await expect(row.locator("td[data-label=Rank]")).toHaveCSS("display", "block");
    const label = await row
      .locator("td[data-label=Title]")
      .evaluate((el) => getComputedStyle(el, "::before").content);
    expect(label).toContain("Title");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  // The Retrieval tab (specs/084-engine-retrieval-tab): counted from infra-plane's own records.
  const askOnce = async (page: Page, question: string): Promise<void> => {
    await signIn(page, "/ask");
    const ask = page.getByRole("button", { name: "Ask", exact: true });
    await expect(async () => {
      await page.getByLabel("Ask a question").fill(question);
      await expect(ask).toBeEnabled({ timeout: 1_000 });
    }).toPass({ timeout: 30_000 });
    await ask.click();
    await expect(page.locator("[data-slot=turn]").first()).toHaveAttribute("data-status", "done", {
      timeout: 40_000,
    });
  };

  test("the Retrieval tab counts an answer's citations from the records", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await askOnce(page, "Where is my spare disk kept?");

    // The Overview's At a glance links to the tab.
    await page.goto("/estate/engines/notes");
    const glance = page.locator("[data-slot=engine-glance]");
    await expect(glance).toContainText("cited in");
    await glance.getByRole("link", { name: "Retrieval" }).click();
    await expect(page).toHaveURL(/\/estate\/engines\/notes\/retrieval$/);
    await expect(
      page.getByRole("navigation", { name: "Tabs" }).getByRole("link", { name: "Retrieval" }),
    ).toBeVisible();

    const stats = page.locator("[data-slot=retrieval-stats] [data-slot=stat]");
    await expect(stats).toHaveCount(6);
    await expect(stats.nth(1)).toContainText("Citations");
    await expect(stats.nth(1).locator(".mono")).not.toHaveText("0");

    // 14 bars and the table that says the same.
    await expect(page.locator("[data-slot=per-day-bar]")).toHaveCount(14);
    await page.locator("[data-slot=per-day-table] summary").click();
    await expect(
      page.getByRole("table", { name: "Citations per day" }).getByRole("row"),
    ).toHaveCount(15);

    // The question's source shows in the most cited table, linking to the answer.
    const row = page.locator("[data-slot=most-cited-row]").first();
    await expect(row).toBeVisible();
    await expect(row.getByRole("link", { name: "Open the answer" })).toHaveAttribute(
      "href",
      /^\/ask\//,
    );

    // The evaluation card and the list of answers that did not use the engine are drawn.
    await expect(page.getByRole("heading", { name: "Evaluation" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Where it did not help" })).toBeVisible();

    const text = (await page.locator("main").innerText()).toLowerCase();
    expect(text).not.toMatch(/https?:\/\//);
    expect(text).not.toMatch(/bearer|authorization/);
  });

  test("at 390 px the Retrieval tables are stacked with labels and nothing scrolls sideways", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await askOnce(page, "Where is my spare disk kept?");
    await page.goto("/estate/engines/notes/retrieval");
    const row = page.locator("[data-slot=most-cited-row]").first();
    await expect(row).toBeVisible({ timeout: 20_000 });
    await expect(page.locator("[data-slot=retrieval-stats]")).toBeVisible();
    await expect(row.locator("td[data-label=Citations]")).toHaveCSS("display", "block");
    const label = await row
      .locator("td[data-label=Document]")
      .evaluate((el) => getComputedStyle(el, "::before").content);
    expect(label).toContain("Document");
    // The stat row is two columns.
    const cols = await page
      .locator("[data-slot=retrieval-stats]")
      .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
    expect(cols).toBe(2);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  // Engine health (specs/085-engine-health). The demo's `docs` source has a control port
  // (IP_FAKE_SOURCE_CONTROL_PORT=9501): POST /down makes it fail, POST /up restores it. The walk
  // always restores it, so the walks that follow are unaffected.
  const SOURCE_CONTROL = process.env.IP_FAKE_SOURCE_CONTROL_URL ?? "http://127.0.0.1:9501";
  const control = async (path: "down" | "up"): Promise<void> => {
    const res = await fetch(`${SOURCE_CONTROL}/${path}`, { method: "POST" });
    expect(res.status).toBe(204);
  };

  test("the Health tab draws the 24-hour strip with a text equivalent, from recorded calls", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await askOnce(page, "Where is my spare disk kept?");
    await page.goto("/estate/engines/notes");
    await page
      .getByRole("navigation", { name: "Tabs" })
      .getByRole("link", { name: "Health" })
      .click();
    await expect(page).toHaveURL(/\/estate\/engines\/notes\/health$/);
    await expect(page.locator("[data-slot=strip-cell]")).toHaveCount(48);
    await expect(page.locator("[data-slot=strip-text]")).toContainText(
      "Of the last 48 half-hours:",
    );
    await expect(page.locator("[data-slot=call-row][data-op=search]")).toBeVisible();
    await expect(page.locator("[data-slot=engine-metrics]")).toContainText(
      "This engine does not report metrics.",
    );
    const text = (await page.locator("main").innerText()).toLowerCase();
    expect(text).not.toMatch(/https?:\/\//);
    expect(text).not.toMatch(/bearer|authorization/);
  });

  test("an engine that stops answering is unreachable, raises one Inbox item and closes it when it answers", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, "/estate/engines/docs");
    const card = page.locator("[data-slot=try-a-search]");
    const field = card.getByLabel("Search docs");
    try {
      await control("down");
      // Three searches that fail, in a row: the limit.
      for (let i = 0; i < 3; i++) {
        await expect(async () => {
          await field.fill(`restore ${i}`);
          await expect(card.getByRole("button", { name: "Search", exact: true })).toBeEnabled({
            timeout: 1_000,
          });
        }).toPass({ timeout: 30_000 });
        await field.press("Enter");
        await expect(card.getByRole("alert").first()).toContainText("Failed after", {
          timeout: 20_000,
        });
      }

      await page.reload();
      const banner = page.locator("[data-slot=unreachable-banner]");
      await expect(banner).toBeVisible();
      await expect(banner).toContainText("3 searches in a row");
      await expect(banner).toContainText("newest error code unreachable");
      await expect(banner).toContainText("Answers go on without it");
      // The tab's attention dot (spec 156), and the capabilities read unknown with the last known value.
      await expect(
        page
          .getByRole("navigation", { name: "Tabs" })
          .getByRole("link", { name: /Overview/ })
          .locator("[data-slot=attention-dot]"),
      ).toBeVisible();
      await expect(page.locator("[data-slot=last-known]").first()).toContainText("last known:");

      // Retrieval still renders while it is unreachable.
      await page.goto("/estate/engines/docs/retrieval");
      await expect(page.locator("[data-slot=retrieval-stats]")).toBeVisible();

      // Exactly one Inbox item, with the facts and no endpoint.
      const inbox = await page.request.get("/api/inbox");
      const items = (
        (await inbox.json()) as { groups: { items: { id: string; kind: string }[] }[] }
      ).groups.flatMap((g) => g.items.filter((i) => i.kind === "engine.unreachable"));
      expect(items.map((i) => i.id)).toEqual(["engine.unreachable:docs"]);
      await page.goto(`/inbox/${encodeURIComponent("engine.unreachable:docs")}`);
      await expect(page.getByText("docs is not answering").first()).toBeVisible();
      await expect(page.getByText(/Error code: unreachable/)).toBeVisible();
      await expect(page.getByText(/3 failed searches in a row/)).toBeVisible();

      // The Changes tab and the Timeline show the change.
      await page.goto("/estate/engines/docs/changes");
      await expect(page.getByText("docs became unreachable").first()).toBeVisible();
      await page.goto("/timeline?window=24h");
      await expect(page.getByText("docs became unreachable").first()).toBeVisible();

      // Restore the source, then Test the connection: it answers, and the item closes itself.
      await control("up");
      await page.goto("/estate/engines/docs");
      await expect(async () => {
        await page.getByRole("button", { name: "Test the connection" }).click();
        await expect(page.locator("[data-slot=connection-test]")).toContainText("it answered", {
          timeout: 5_000,
        });
      }).toPass({ timeout: 30_000 });
      await page.reload();
      await expect(page.locator("[data-slot=unreachable-banner]")).toHaveCount(0);
      const after = await page.request.get("/api/inbox");
      const left = (
        (await after.json()) as { groups: { items: { kind: string }[] }[] }
      ).groups.flatMap((g) => g.items.filter((i) => i.kind === "engine.unreachable"));
      expect(left).toHaveLength(0);
      await page.goto("/estate/engines/docs/changes");
      await expect(page.getByText("docs is answering again").first()).toBeVisible();
    } finally {
      await control("up");
    }
  });
});
