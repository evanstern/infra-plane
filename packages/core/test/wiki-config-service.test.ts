// Spec 121 T001: the wiki configuration service. Records are layered over the file entries, the
// live map follows every change, and one unreadable wiki never blocks the others. The clock is
// injected, so the test is the same at any hour.
import type { WikiConfigEntry } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createWikiConfigService, type WikiBuild, type WikiPort } from "../src/index.js";
import { createMiniStore } from "./support/mini-store.js";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;
const agent = { kind: "agent", keyId: "k1" } as const;

const port = (name: string, label: string, version: string, notes = 2): WikiPort => ({
  describe: () => ({ name, label, version }),
  index: () => [
    {
      heading: "Notes",
      notes: Array.from({ length: notes }, (_, i) => ({
        name: `n${i}`,
        title: `N${i}`,
        description: "d",
        kind: "concept" as const,
      })),
    },
  ],
  search: () => [],
  read: (n) => ({ found: false, missing: "note", message: `no note ${n}` }),
});

const lab: WikiConfigEntry = {
  name: "lab-wiki",
  label: "Lab wiki",
  adapter: "folder",
  path: "/wikis/lab",
  version: { basis: "fixed", value: "7" },
  enabled: true,
};

/** A builder that opens any path except "/wikis/gone" and reports a problem for "/wikis/bad". */
const build = (e: WikiConfigEntry): WikiBuild => {
  if (e.path === "/wikis/gone") throw new Error(`wiki ${e.name}: cannot read the wiki folder`);
  return {
    port: port(e.name, e.label, e.version.basis === "fixed" ? e.version.value : "mtime-v"),
    problems: e.path === "/wikis/bad" ? [{ note: "x", message: "x.md: no front matter" }] : [],
  };
};

const setup = (fileEntries: WikiConfigEntry[] = [lab], bundled = true) => {
  const store = createMiniStore();
  const svc = createWikiConfigService({
    store,
    clock: () => NOW,
    fileEntries,
    build,
    bundled: bundled ? { port: port("app-docs", "App docs", "1.0.0", 3), problems: [] } : null,
  });
  return { svc, store };
};

describe("effective set", () => {
  it("is the bundled wiki plus the file's wikis, with origin, notes and version", async () => {
    const { svc } = setup();
    await svc.refresh();
    const { wikis } = await svc.list();
    expect(wikis.map((w) => [w.name, w.origin, w.notes, w.version, w.status])).toEqual([
      ["app-docs", "bundled", 3, "1.0.0", "ok"],
      ["lab-wiki", "file", 2, "7", "ok"],
    ]);
    expect([...svc.wikis.keys()]).toEqual(["app-docs", "lab-wiki"]);
  });

  it("is only the file's wikis when the bundled one is off", async () => {
    const { svc } = setup([lab], false);
    await svc.refresh();
    expect([...svc.wikis.keys()]).toEqual(["lab-wiki"]);
  });

  it("lists an unreadable wiki with its problem and still serves the others", async () => {
    const { svc } = setup([lab, { ...lab, name: "gone-wiki", path: "/wikis/gone" }]);
    await svc.refresh();
    const gone = (await svc.list()).wikis.find((w) => w.name === "gone-wiki");
    expect(gone).toMatchObject({ status: "unreadable", notes: 0, version: null });
    expect(gone?.problems[0]?.message).toContain("cannot read the wiki folder");
    expect([...svc.wikis.keys()]).toEqual(["app-docs", "lab-wiki"]);
    expect(svc.problemLines().join("\n")).toContain("gone-wiki");
  });

  it("serves a wiki that reports problems and marks it so", async () => {
    const { svc } = setup([{ ...lab, path: "/wikis/bad" }]);
    await svc.refresh();
    const w = (await svc.list()).wikis.find((x) => x.name === "lab-wiki");
    expect(w).toMatchObject({ status: "problems", problems: [{ note: "x" }] });
    expect(svc.wikis.has("lab-wiki")).toBe(true);
  });
});

describe("records over the file", () => {
  it("a record overrides the fields it names and is reported as an override", async () => {
    const { svc } = setup();
    const view = await svc.set(operator, "lab-wiki", { label: "Lab (app)" }, null);
    expect(view).toMatchObject({
      label: "Lab (app)",
      origin: "file",
      path: "/wikis/lab",
      recordVersion: 1,
      overrides: { label: "Lab (app)" },
    });
    expect(svc.wikis.get("lab-wiki")?.describe().label).toBe("Lab (app)");
  });

  it("a record can disable a file wiki, and removing it brings the wiki back", async () => {
    const { svc } = setup();
    await svc.refresh();
    const off = await svc.set(operator, "lab-wiki", { enabled: false }, null);
    expect(off.status).toBe("disabled");
    expect(svc.wikis.has("lab-wiki")).toBe(false);
    const back = await svc.remove(operator, "lab-wiki", 1);
    expect(back.removed).toEqual({ enabled: false });
    expect(back.wiki).toMatchObject({ status: "ok", recordVersion: null });
    expect(svc.wikis.has("lab-wiki")).toBe(true);
  });

  it("an app-only wiki needs every field, joins the map at once and leaves it on remove", async () => {
    const { svc } = setup([]);
    await expect(svc.set(operator, "notes-wiki", { label: "Notes" }, null)).rejects.toMatchObject({
      code: "wiki.invalid",
    });
    const made = await svc.set(
      operator,
      "notes-wiki",
      {
        label: "Notes",
        adapter: "folder",
        path: "/wikis/notes",
        version: { basis: "mtime" },
      },
      null,
    );
    expect(made).toMatchObject({ origin: "app", status: "ok", version: "mtime-v" });
    expect(svc.wikis.has("notes-wiki")).toBe(true);
    const gone = await svc.remove(operator, "notes-wiki", 1);
    expect(gone.wiki).toBeNull();
    expect(svc.wikis.has("notes-wiki")).toBe(false);
    expect(await svc.get("notes-wiki")).toBeNull();
  });

  it("an app wiki whose folder is unreadable is saved and listed with its problem", async () => {
    const { svc } = setup([]);
    const made = await svc.set(
      operator,
      "gone-wiki",
      { label: "Gone", adapter: "folder", path: "/wikis/gone", version: { basis: "mtime" } },
      null,
    );
    expect(made.status).toBe("unreadable");
    expect(svc.wikis.has("gone-wiki")).toBe(false);
  });

  it("records survive a restart: a new service over the same store reads them", async () => {
    const { svc, store } = setup([]);
    await svc.set(
      operator,
      "notes-wiki",
      { label: "Notes", adapter: "folder", path: "/wikis/notes", version: { basis: "mtime" } },
      null,
    );
    const again = createWikiConfigService({ store, clock: () => NOW, build });
    await again.refresh();
    expect([...again.wikis.keys()]).toEqual(["notes-wiki"]);
  });
});

describe("guards", () => {
  it("refuses an agent, the bundled name and a bad name", async () => {
    const { svc } = setup();
    await expect(svc.set(agent, "lab-wiki", { label: "x" }, null)).rejects.toMatchObject({
      code: "not-operator",
    });
    await expect(svc.set(operator, "app-docs", { label: "x" }, null)).rejects.toMatchObject({
      code: "wiki.invalid",
    });
    await expect(svc.set(operator, "Bad Name", { label: "x" }, null)).rejects.toMatchObject({
      code: "wiki.invalid",
    });
  });

  it("a stale version is wiki.conflict, and removing an unknown wiki is wiki.not_found", async () => {
    const { svc } = setup();
    await svc.set(operator, "lab-wiki", { label: "A" }, null);
    await expect(svc.set(operator, "lab-wiki", { label: "B" }, null)).rejects.toMatchObject({
      code: "wiki.conflict",
    });
    await expect(svc.set(operator, "lab-wiki", { label: "B" }, 1)).resolves.toMatchObject({
      recordVersion: 2,
    });
    await expect(svc.remove(operator, "nope", null)).rejects.toMatchObject({
      code: "wiki.not_found",
    });
  });

  it("rejects a relative path and an unknown field", async () => {
    const { svc } = setup();
    await expect(
      svc.set(operator, "lab-wiki", { path: "relative/dir" }, null),
    ).rejects.toMatchObject({
      code: "wiki.invalid",
    });
    await expect(
      svc.set(operator, "lab-wiki", { surprise: 1 } as never, null),
    ).rejects.toMatchObject({ code: "wiki.invalid" });
  });
});
