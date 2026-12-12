import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PortError } from "@infra-plane/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createFileCatalog, demoCatalogEntries } from "../src/index.js";

const soon = () => new Date(Date.now() + 5000);
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "catalog-file-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("catalog-file", () => {
  it("serves an empty catalog when the file does not exist yet", async () => {
    const c = createFileCatalog({ name: "c", path: join(dir, "none.yaml") });
    expect(await c.list(soon())).toEqual({ entries: [], unreadable: [] });
  });

  it("writes by rename: no temporary file is left and the file always parses", async () => {
    const path = join(dir, "c.yaml");
    const c = createFileCatalog({ name: "c", path });
    const e = demoCatalogEntries()[0];
    if (!e) throw new Error("no demo entry");
    await c.put(e, null, null, soon());
    expect(await readdir(dir)).toEqual(["c.yaml"]);
    const text = await readFile(path, "utf8");
    expect(() => JSON.parse(text)).not.toThrow();
  });

  it("serves two concurrent puts of different names without losing either", async () => {
    const c = createFileCatalog({ name: "c", path: join(dir, "c.yaml") });
    const [a, b] = demoCatalogEntries();
    if (!a || !b) throw new Error("demo");
    await Promise.all([c.put(a, null, null, soon()), c.put(b, null, null, soon())]);
    expect((await c.list(soon())).entries.map((e) => e.name).sort()).toEqual(
      [a.name, b.name].sort(),
    );
  });

  it("reports a file that is not a catalog as Invalid, not as empty", async () => {
    const path = join(dir, "c.yaml");
    await writeFile(path, "not: [a catalog");
    const c = createFileCatalog({ name: "c", path });
    const err = await c.list(soon()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PortError);
    expect((err as PortError).code).toBe("Invalid");
  });

  it("keeps entries in memory when it has no path, starting from a seed", async () => {
    const c = createFileCatalog({ name: "demo", path: null, seed: demoCatalogEntries() });
    expect((await c.list(soon())).entries.map((e) => e.name)).toEqual(["shop", "proxy", "scratch"]);
    expect((await c.get("shop", soon()))?.version).toBe(1);
  });

  it("ships a demo catalog placed on the fake runtime's stacks", () => {
    const demo = demoCatalogEntries();
    expect(demo).toHaveLength(3);
    const stacks = demo.map((e) =>
      e.placement && "stack" in e.placement ? e.placement.stack : "",
    );
    expect(stacks).toEqual([
      "docker-example-01/shop",
      "docker-example-01/proxy",
      "docker-example-01/ungrouped",
    ]);
    expect(demo.some((e) => e.backup?.expected === "none")).toBe(true);
    expect(demo.some((e) => e.backup?.expected === "subject")).toBe(true);
  });
});
