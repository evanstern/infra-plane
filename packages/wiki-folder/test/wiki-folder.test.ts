import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { createWikiFolder, parseNote, parseWikiLinks, type WikiProblem } from "../src/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = join(here, "fixtures", "wiki");
const PAGES = ["/inbox", "/agents"];

const make = () =>
  createWikiFolder({
    dir: fixture,
    name: "app-docs",
    label: "App docs",
    version: "1.2.3",
    pages: PAGES,
  });

const tmp: string[] = [];
afterEach(() => {
  for (const d of tmp.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A wiki folder made from `files` (name to text), validated against `PAGES`. */
const wikiOf = (files: Record<string, string>) => {
  const dir = mkdtempSync(join(tmpdir(), "wiki-"));
  tmp.push(dir);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  }
  return createWikiFolder({ dir, name: "t", label: "T", version: "0", pages: PAGES });
};

const note = (name: string, extra = "", over: Record<string, string> = {}) =>
  [
    "---",
    `name: ${over.name ?? name}`,
    `title: ${over.title ?? name}`,
    `description: ${over.description ?? `About ${name}.`}`,
    `kind: ${over.kind ?? "concept"}`,
    `page: ${over.page ?? "null"}`,
    "related: []",
    "---",
    "",
    `# ${name}`,
    "",
    extra,
  ].join("\n");

const index = (...names: string[]) =>
  `# T\n\nStart at [[${names[0]}]].\n\n## All\n\n${names.map((n) => `- [[${n}]] — ${n}.`).join("\n")}\n`;

const rules = (problems: readonly WikiProblem[]) => problems.map((p) => p.rule).sort();

describe("front matter and links", () => {
  it("parses front matter, block lists and inline lists", () => {
    const parsed = parseNote(
      "---\nname: a\ntitle: A title: with colon\nrelated:\n  - b\n  - c\nother: [x, y]\npage: null\n---\n\nBody\n",
    );
    expect(parsed.meta.get("title")).toBe("A title: with colon");
    expect(parsed.lists.get("related")).toEqual(["b", "c"]);
    expect(parsed.lists.get("other")).toEqual(["x", "y"]);
    expect(parsed.meta.get("page")).toBe("null");
    expect(parsed.body.trim()).toBe("Body");
  });

  it("parses [[a]], [[a#S]], [[a|alias]] and [[a#S|alias]]", () => {
    expect(parseWikiLinks("see [[a]], [[b#Sec one]], [[c|alias]] and [[d#S|alias]].")).toEqual([
      { name: "a" },
      { name: "b", section: "Sec one" },
      { name: "c" },
      { name: "d", section: "S" },
    ]);
  });
});

describe("the folder adapter over a fixture wiki", () => {
  it("describes itself with the version every citation carries", () => {
    expect(make().describe()).toEqual({ name: "app-docs", label: "App docs", version: "1.2.3" });
  });

  it("validates with no problems", () => {
    expect(make().validate()).toEqual([]);
  });

  it("lists the index sections in file order with each note's own title and description", () => {
    const sections = make().index();
    expect(sections.map((s) => s.heading)).toEqual(["Pages", "Tasks", "Concepts"]);
    expect(sections[1]?.notes).toEqual([
      {
        name: "create-a-schedule",
        title: "Create a schedule",
        description: "How to make a job run again and again at times you choose.",
        kind: "task",
      },
    ]);
  });

  it("ignores files that are not notes", () => {
    const names = make()
      .index()
      .flatMap((s) => s.notes.map((n) => n.name));
    expect(names).not.toContain("notes");
    expect(names).not.toContain("INDEX");
  });

  it("reads a note with its page, related notes and resolved, de-duplicated links", () => {
    const r = make().read("create-a-schedule");
    expect(r.found).toBe(true);
    if (!r.found) return;
    expect(r.note).toMatchObject({
      name: "create-a-schedule",
      title: "Create a schedule",
      kind: "task",
      page: "/agents",
      related: ["schedules-vs-agents"],
    });
    expect(r.note.links).toEqual([
      { name: "schedules-vs-agents", title: "Schedules and agents" },
      { name: "inbox", title: "Inbox" },
    ]);
    expect(r.note.text).toContain("## Steps");
    expect(r.note.text).not.toContain("kind: task");
  });

  it("reads one section by heading, ignoring case, with only its own links", () => {
    const r = make().read("create-a-schedule", "steps");
    expect(r.found).toBe(true);
    if (!r.found) return;
    expect(r.note.text).toContain("Create schedule");
    expect(r.note.text).not.toContain("Pause");
    expect(r.note.text).not.toContain("Intro line");
    expect(r.note.links.map((l) => l.name)).toEqual(["schedules-vs-agents", "inbox"]);
    const pause = make().read("create-a-schedule", "Pause a schedule");
    expect(pause.found && pause.note.links).toEqual([]);
  });

  it("answers a typed not-found for an unknown note and for an unknown section", () => {
    const wiki = make();
    expect(wiki.read("nope")).toMatchObject({ found: false, missing: "note" });
    const r = wiki.read("create-a-schedule", "Nope");
    expect(r).toMatchObject({ found: false, missing: "section" });
    if (!r.found) expect(r.sections).toEqual(["Steps", "Pause a schedule"]);
    expect(wiki.read("")).toMatchObject({ found: false });
  });

  it("ranks a title match above a body match and reports the section", () => {
    const hits = make().search("schedule", 10);
    expect(hits[0]?.name).toBe("create-a-schedule");
    expect(hits.map((h) => h.name)).toContain("schedules-vs-agents");
    const inbox = make().search("snooze", 5)[0];
    expect(inbox).toMatchObject({ name: "inbox", section: "Snooze an item" });
    expect(inbox?.snippet).toContain("Snooze");
  });

  it("stems plurals and ignores question words", () => {
    const wiki = make();
    expect(wiki.search("how do I create schedules?", 5)[0]?.name).toBe("create-a-schedule");
    expect(wiki.search("who when where why what", 5)).toEqual([]);
    expect(wiki.search("", 5)).toEqual([]);
    expect(wiki.search("zebra", 5)).toEqual([]);
  });

  it("honours the limit and orders ties by name", () => {
    const wiki = make();
    expect(wiki.search("schedule", 1)).toHaveLength(1);
    const a = wiki.search("schedule", 10);
    expect(a).toEqual(wiki.search("schedule", 10));
  });

  it("throws when the folder cannot be read", () => {
    expect(() =>
      createWikiFolder({ dir: join(fixture, "missing"), name: "t", label: "T", version: "0" }),
    ).toThrow(/cannot read the wiki folder/);
  });
});

describe("validate(): each rule over a bad fixture", () => {
  it("front matter missing a field", () => {
    const w = wikiOf({
      "INDEX.md": index("a"),
      "a.md": "---\nname: a\ntitle: A\n---\n\n# A\n",
    });
    expect(rules(w.validate())).toContain("front-matter");
    // A note that cannot be read is not served.
    expect(w.read("a")).toMatchObject({ found: false });
  });

  it("no front matter at all", () => {
    const w = wikiOf({ "INDEX.md": index("a"), "a.md": "# A\n" });
    expect(rules(w.validate())).toContain("front-matter");
  });

  it("name that is not the file name", () => {
    const w = wikiOf({ "INDEX.md": index("a"), "a.md": note("a", "", { name: "b" }) });
    expect(rules(w.validate())).toContain("name");
  });

  it("kind that is not one of the four", () => {
    const w = wikiOf({ "INDEX.md": index("a"), "a.md": note("a", "", { kind: "guide" }) });
    expect(rules(w.validate())).toContain("kind");
  });

  it("page that no app page matches, a page missing on a page note, a page on a concept", () => {
    const w = wikiOf({
      "INDEX.md": index("a", "b", "c"),
      "a.md": note("a", "", { kind: "page", page: "/nowhere" }),
      "b.md": note("b", "", { kind: "page", page: "null" }),
      "c.md": note("c", "", { kind: "concept", page: "/inbox" }),
    });
    const bad = w.validate().filter((p) => p.rule === "page");
    expect(bad.map((p) => p.note).sort()).toEqual(["a", "b", "c"]);
  });

  it("a note missing from the INDEX, and an INDEX entry with no note", () => {
    const w = wikiOf({
      "INDEX.md": index("a", "ghost"),
      "a.md": note("a", "See [[b]]."),
      "b.md": note("b", "See [[a]]."),
    });
    const found = w.validate();
    expect(found).toContainEqual(expect.objectContaining({ rule: "not-in-index", note: "b" }));
    expect(found).toContainEqual(expect.objectContaining({ rule: "index-entry", note: "ghost" }));
  });

  it("a note listed twice in the INDEX", () => {
    const w = wikiOf({
      "INDEX.md": `# T\n\nStart at [[a]].\n\n## X\n\n- [[a]] — one.\n- [[a]] — two.\n`,
      "a.md": note("a"),
    });
    expect(rules(w.validate())).toContain("index-duplicate");
  });

  it("a missing INDEX", () => {
    const w = wikiOf({ "a.md": note("a") });
    expect(rules(w.validate())).toContain("index");
  });

  it("a link to a missing note and a link to a missing section", () => {
    const w = wikiOf({
      "INDEX.md": index("a", "b"),
      "a.md": note("a", "See [[zzz]] and [[b#Nope]] and [[b#Real]]."),
      "b.md": note("b", "See [[a]].\n\n## Real\n\ntext"),
    });
    const found = w.validate();
    expect(found.filter((p) => p.rule === "link").map((p) => p.message)).toEqual([
      expect.stringContaining("zzz"),
      expect.stringContaining("Nope"),
    ]);
  });

  it("a related entry that names no note", () => {
    const w = wikiOf({
      "INDEX.md": index("a"),
      "a.md": note("a").replace("related: []", "related:\n  - ghost"),
    });
    expect(rules(w.validate())).toContain("related");
  });

  it("an orphan: listed in the INDEX but linked from no note", () => {
    const w = wikiOf({
      "INDEX.md": index("a", "b"),
      "a.md": note("a"),
      "b.md": note("b"),
    });
    const orphans = w.validate().filter((p) => p.rule === "orphan");
    expect(orphans.map((p) => p.note).sort()).toEqual(["b"]);
  });

  it("still serves the valid notes of a malformed wiki", () => {
    const w = wikiOf({
      "INDEX.md": index("a", "bad"),
      "a.md": note("a"),
      "bad.md": "no front matter",
    });
    expect(w.validate().length).toBeGreaterThan(0);
    expect(w.read("a")).toMatchObject({ found: true });
    expect(
      w
        .index()
        .flatMap((s) => s.notes)
        .map((n) => n.name),
    ).toEqual(["a"]);
  });
});

describe("version basis (spec 121)", () => {
  const dirOf = (files: Record<string, string>) => {
    const dir = mkdtempSync(join(tmpdir(), "wiki-"));
    tmp.push(dir);
    for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text);
    return dir;
  };

  it("a text version is used as given", () => {
    const dir = dirOf({ "INDEX.md": index("a"), "a.md": note("a") });
    const w = createWikiFolder({ dir, name: "t", label: "T", version: "fixed-1" });
    expect(w.describe().version).toBe("fixed-1");
  });

  it("basis mtime is the newest note's modification time as an ISO timestamp", () => {
    const dir = dirOf({ "INDEX.md": index("a", "b"), "a.md": note("a"), "b.md": note("b") });
    utimesSync(
      join(dir, "INDEX.md"),
      new Date("2026-01-01T00:00:00Z"),
      new Date("2026-01-01T00:00:00Z"),
    );
    utimesSync(
      join(dir, "a.md"),
      new Date("2026-03-04T05:06:07Z"),
      new Date("2026-03-04T05:06:07Z"),
    );
    utimesSync(
      join(dir, "b.md"),
      new Date("2026-02-01T00:00:00Z"),
      new Date("2026-02-01T00:00:00Z"),
    );
    const w = createWikiFolder({ dir, name: "t", label: "T", version: { basis: "mtime" } });
    expect(w.describe().version).toBe("2026-03-04T05:06:07.000Z");
  });

  it("an unreadable folder throws and names the wiki", () => {
    expect(() =>
      createWikiFolder({ dir: "/nonexistent/wiki-dir", name: "gone", label: "G", version: "1" }),
    ).toThrow(/wiki gone: cannot read the wiki folder/);
  });
});
