// Spec 121 T002: wiki_list (read, offered to agents) and wiki_set / wiki_remove (record, operator
// only, with a preview and an inverse, audited, conflict on a stale version), and the docs tools
// following the live map.
import type { WikiConfigEntry } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  type AuditInput,
  createWikiConfigService,
  DEFAULT_AGENT_TOOL_SET,
  INVESTIGATOR_TOOL_SET,
  invokeOperation,
  OPERATOR_ONLY_OPERATIONS,
  type OperationServices,
  operationRegistry,
  portFeatures,
  resolveToolSet,
  type WikiPort,
} from "../src/index.js";
import { createMiniStore } from "./support/mini-store.js";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;
const agent = { kind: "agent", keyId: "k1" } as const;
const WRITES = ["wiki_set", "wiki_remove"];

const port = (e: { name: string; label: string; version: string }): WikiPort => ({
  describe: () => ({ name: e.name, label: e.label, version: e.version }),
  index: () => [
    {
      heading: "Notes",
      notes: [
        { name: "boot", title: "Boot order", description: "How the lab boots.", kind: "concept" },
      ],
    },
  ],
  search: () => [],
  read: (n) =>
    n === "boot"
      ? {
          found: true,
          note: {
            name: "boot",
            title: "Boot order",
            description: "How the lab boots.",
            kind: "concept",
            page: null,
            related: [],
            text: "Start storage first.",
            links: [],
          },
        }
      : { found: false, missing: "note", message: `no note is named "${n}"` },
});

const body = {
  name: "lab-wiki",
  expectedVersion: null,
  label: "Lab wiki",
  adapter: "folder",
  path: "/wikis/lab",
  version: { basis: "fixed", value: "7" },
};

const setup = (fileEntries: WikiConfigEntry[] = []) => {
  const entries: AuditInput[] = [];
  const wikiConfig = createWikiConfigService({
    store: createMiniStore(),
    clock: () => NOW,
    fileEntries,
    build: (e) => ({
      port: port({
        name: e.name,
        label: e.label,
        version: e.version.basis === "fixed" ? e.version.value : "t",
      }),
      problems: [],
    }),
  });
  const services = {
    audit: {
      record: async (input: AuditInput) => {
        entries.push(input);
        return input as never;
      },
    },
    wikiConfig,
    wikis: wikiConfig.wikis,
  } as unknown as OperationServices;
  const call = (id: string, input: unknown, actor: typeof agent | typeof operator = operator) =>
    invokeOperation(operationRegistry, id, input, { services, actor, surface: "mcp" });
  return { call, entries, services, wikiConfig };
};

describe("registration", () => {
  it("wiki_list is a read operation offered to agents", () => {
    const op = operationRegistry.get("wiki_list");
    expect(op?.effect).toBe("read");
    expect(op?.hints?.readOnly).toBe(true);
    expect(op?.requires).toEqual({ port: "wikiConfig", feature: "configured" });
    expect(DEFAULT_AGENT_TOOL_SET.operations).toContain("wiki_list");
    expect(INVESTIGATOR_TOOL_SET.operations).toContain("wiki_list");
  });

  it("the two writes are record operations with a preview and an inverse, operator only", () => {
    for (const id of WRITES) {
      const op = operationRegistry.get(id);
      expect(op?.effect).toBe("record");
      expect(typeof op?.preview).toBe("function");
      expect(op?.inverse).toBeDefined();
      expect(OPERATOR_ONLY_OPERATIONS).toContain(id);
      expect(DEFAULT_AGENT_TOOL_SET.operations).not.toContain(id);
      expect(INVESTIGATOR_TOOL_SET.operations).not.toContain(id);
    }
    expect(operationRegistry.get("wiki_set")?.inverse?.operation).toBe("wiki_remove");
    expect(operationRegistry.get("wiki_remove")?.inverse?.operation).toBe("wiki_set");
  });

  it("wiki_list is offered once a wiki besides app-docs is set; the writes need only the service", async () => {
    const hv = { capabilities: () => ({ taskLog: true }) } as never;
    const ids = (wikiConfig?: ReturnType<typeof setup>["wikiConfig"]) =>
      resolveToolSet(
        operationRegistry,
        { id: "all", operations: operationRegistry.list.map((o) => o.id) },
        portFeatures({ hypervisor: hv, ...(wikiConfig ? { wikiConfig } : {}) }),
      ).map((o) => o.id);
    expect(ids()).not.toContain("wiki_list");
    for (const id of WRITES) expect(ids()).not.toContain(id);
    const bare = setup();
    expect(ids(bare.wikiConfig)).not.toContain("wiki_list");
    for (const id of WRITES) expect(ids(bare.wikiConfig)).toContain(id);
    const withFile = setup([
      {
        name: "lab-wiki",
        label: "Lab",
        adapter: "folder",
        path: "/wikis/lab",
        version: { basis: "mtime" },
        enabled: true,
      },
    ]);
    expect(ids(withFile.wikiConfig)).toContain("wiki_list");
  });
});

describe("the operations", () => {
  it("set, list and remove write audited records, each by the operator", async () => {
    const { call, entries } = setup();
    expect((await call("wiki_set", body)).kind).toBe("ok");
    const listed = await call("wiki_list", {}, agent);
    expect(
      (listed as { kind: "ok"; value: { wikis: { name: string; status: string }[] } }).value.wikis,
    ).toMatchObject([{ name: "lab-wiki", status: "ok" }]);
    expect((await call("wiki_remove", { name: "lab-wiki" })).kind).toBe("ok");
    const done = entries.filter((e) => e.outcome === "succeeded");
    expect(done.map((e) => e.tool)).toEqual(["wiki_set", "wiki_list", "wiki_remove"]);
    expect(done[0]?.target).toEqual({ wiki: "lab-wiki" });
    expect(entries.every((e) => e.kind === "change" || e.kind === "read")).toBe(true);
  });

  it("refuses an agent on a write, audited as refused", async () => {
    const { call, entries } = setup();
    for (const id of WRITES) {
      const r = await call(id, id === "wiki_set" ? body : { name: "lab-wiki" }, agent);
      expect(r.kind).not.toBe("ok");
    }
    expect(entries.some((e) => e.outcome === "succeeded")).toBe(false);
  });

  it("a stale version is wiki.conflict", async () => {
    const { call } = setup();
    await call("wiki_set", body);
    const again = await call("wiki_set", { ...body, label: "Other" });
    expect(JSON.stringify(again)).toContain("wiki.conflict");
  });

  it("the remove inverse puts the dropped fields back", async () => {
    const { call } = setup();
    await call("wiki_set", body);
    const removed = await call("wiki_remove", { name: "lab-wiki" });
    const op = operationRegistry.get("wiki_remove");
    const inv = op?.inverse?.input(
      { name: "lab-wiki" },
      (removed as { value: unknown }).value as never,
    );
    expect(inv).toMatchObject({ name: "lab-wiki", expectedVersion: null, label: "Lab wiki" });
  });

  it("the preview reads the record and refuses an unknown wiki for a remove", async () => {
    const { services } = setup();
    const ctx = { services, actor: operator, surface: "mcp" } as never;
    const set = operationRegistry.get("wiki_set");
    await expect(set?.preview?.(ctx, body as never)).resolves.toMatchObject({
      records: [{ kind: "wiki", id: "lab-wiki", state: "new" }],
    });
    const rm = operationRegistry.get("wiki_remove");
    await expect(rm?.preview?.(ctx, { name: "ghost" } as never)).rejects.toBeDefined();
  });
});

describe("the docs tools follow the live map", () => {
  it("reach a wiki set after start, cite it with its label and version, and lose it on remove", async () => {
    const { call, wikiConfig } = setup();
    await wikiConfig.refresh();
    expect(
      JSON.stringify(await call("docs_read", { note: "boot", wiki: "lab-wiki" }, agent)),
    ).toContain("no wiki");
    await call("wiki_set", body);
    const read = await call("docs_read", { note: "boot", wiki: "lab-wiki" }, agent);
    expect(read).toMatchObject({
      kind: "ok",
      value: { wiki: "lab-wiki", label: "Lab wiki", version: "7" },
    });
    const index = await call("docs_index", { wiki: "lab-wiki" }, agent);
    expect((index as unknown as { value: { wikis: { name: string }[] } }).value.wikis).toEqual([
      { name: "lab-wiki", label: "Lab wiki" },
    ]);
    await call("wiki_remove", { name: "lab-wiki" });
    expect(
      JSON.stringify(await call("docs_read", { note: "boot", wiki: "lab-wiki" }, agent)),
    ).toContain("no wiki");
  });
});
