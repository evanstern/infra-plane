import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createAppDocsSource } from "../src/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, "fixtures", "help");
const realHelp = join(here, "..", "..", "..", "docs", "help");
const later = () => new Date(Date.now() + 2000);
const built = new Date("2026-12-12T00:00:00Z");

const make = () => createAppDocsSource({ dir: fixtures, version: "1.2.3", updatedAt: built });

describe("app-docs source", () => {
  it("declares a document source with an exact version basis", () => {
    const source = make();
    expect(source.name).toBe("app-docs");
    expect(source.capabilities()).toEqual({
      currentVersion: true,
      versionBasis: "exact",
      kind: "document",
    });
  });

  it("splits each page into items by section, with stable ids", async () => {
    const source = make();
    const hits = await source.search("schedule", later());
    expect(hits.map((h) => h.id).sort()).toEqual(
      ["schedules#create-a-schedule", "schedules#pause-a-schedule"].sort(),
    );
    const item = await source.fetch("schedules#create-a-schedule", later());
    expect(item).toMatchObject({
      id: "schedules#create-a-schedule",
      title: "Schedules and agents: Create a schedule",
      kind: "document",
      updatedAt: built,
      ref: { locator: "docs/help/schedules.md#create-a-schedule", version: "1.2.3", url: null },
    });
  });

  it("fetch starts with the Page line and holds the section text", async () => {
    const item = await make().fetch("schedules#create-a-schedule", later());
    expect(item?.content.split("\n")[0]).toBe("Page: /agents");
    expect(item?.content).toContain("Create schedule");
    expect(item?.content).not.toContain("Pause");
  });

  it("keeps the text before the first section as an overview", async () => {
    const item = await make().fetch("schedules#overview", later());
    expect(item?.title).toBe("Schedules and agents: Overview");
    expect(item?.content).toContain("Intro text");
  });

  it("makes ids unique when a heading repeats, and ignores non-Markdown files", async () => {
    const source = make();
    expect(await source.fetch("inbox#snooze-an-item", later())).not.toBeNull();
    const second = await source.fetch("inbox#snooze-an-item-2", later());
    expect(second?.content).toContain("second section");
    expect(await source.fetch("notes#overview", later())).toBeNull();
  });

  it("ranks a how-to question onto the matching section, title first", async () => {
    const source = make();
    const hits = await source.search("How do I create a schedule?", later());
    expect(hits[0]?.id).toBe("schedules#create-a-schedule");
    expect(hits[0]?.rank).toBe(1);
    expect(hits.map((h) => h.rank)).toEqual(hits.map((_, i) => i + 1));
    expect(hits[0]?.snippet).toBeTruthy();
  });

  it("is deterministic and returns nothing when no term matches", async () => {
    const source = make();
    const a = await source.search("snooze", later());
    const b = await source.search("snooze", later());
    expect(a).toEqual(b);
    expect(await source.search("zebra", later())).toEqual([]);
    expect(await source.search("the a of", later())).toEqual([]);
  });

  it("answers currentVersion with the app version, or gone for a removed item", async () => {
    const source = make();
    const item = await source.fetch("inbox#snooze-an-item", later());
    if (!item) throw new Error("fixture missing");
    expect(await source.currentVersion(item.ref, later())).toEqual({
      known: true,
      version: "1.2.3",
    });
    expect(
      await source.currentVersion(
        { locator: "docs/help/inbox.md#nope", version: "1.2.3", url: null },
        later(),
      ),
    ).toEqual({ known: false, reason: "gone" });
  });

  it("falls back to the file modification time when no updatedAt is given", async () => {
    const source = createAppDocsSource({ dir: fixtures, version: "1.2.3" });
    const item = await source.fetch("inbox#snooze-an-item", later());
    expect(item?.updatedAt.getTime()).toBeGreaterThan(0);
    expect(item?.updatedAt.getTime()).not.toBe(built.getTime());
  });

  it("refuses a folder it cannot read", () => {
    expect(() => createAppDocsSource({ dir: join(fixtures, "missing"), version: "1" })).toThrow(
      /app-docs/,
    );
  });

  it("reads the real operator guides: every page has a title and a page path", async () => {
    const source = createAppDocsSource({ dir: realHelp, version: "dev" });
    const hits = await source.search("create a schedule", later());
    expect(hits[0]?.id).toBe("schedules-and-agents#create-a-schedule");
    for (const hit of await source.search("approve plan snooze incident secret", later())) {
      const item = await source.fetch(hit.id, later());
      expect(item?.content.startsWith("Page: /")).toBe(true);
      expect(item?.title).toMatch(/: /);
    }
  });
});
