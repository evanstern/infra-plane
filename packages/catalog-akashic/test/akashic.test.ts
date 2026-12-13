import { PortError } from "@infra-plane/core";
import { afterEach, describe, expect, it } from "vitest";
import {
  CATALOG_TAG,
  createAkashicCatalog,
  parseEntryBody,
  renderEntryBody,
  serviceTag,
} from "../src/index.js";
import { type FakeAkashic, startFakeAkashic } from "./server.js";

const soon = () => new Date(Date.now() + 5000);
const input = (name: string, purpose = "Sells things.") => ({
  name,
  displayName: "The shop",
  purpose,
  placement: { stack: "docker-example-01/shop" },
  docs: [{ title: "Runbook", ref: "akashic:abc" }],
  backup: { expected: "subject" as const, subject: "service:shop" },
  notes: "",
});

let fake: FakeAkashic;
const make = (extra: { readOnly?: boolean } = {}) => {
  fake = startFakeAkashic();
  return createAkashicCatalog({ name: "c", transport: () => fake.transport(), ...extra });
};
afterEach(async () => {
  await fake.close();
});

const code = async (p: Promise<unknown>) => {
  const e = await p.then(
    () => null,
    (x: unknown) => x,
  );
  expect(e).toBeInstanceOf(PortError);
  return (e as PortError).code;
};

describe("catalog-akashic", () => {
  it("declares itself as akashic and writable", () => {
    const c = make();
    expect(c.kind).toBe("akashic");
    expect(c.capabilities()).toEqual({ write: true });
  });

  it("creates one tagged notes entry: purpose paragraph, then the fenced block", async () => {
    const c = make();
    const e = await c.put(input("shop"), null, "operator:alice", soon());
    const add = fake.calls.find((x) => x.tool === "add_knowledge");
    expect(add?.args).toMatchObject({
      title: "Service: shop",
      category: "notes",
      scope: "global",
      tags: [CATALOG_TAG, serviceTag("shop")],
    });
    const stored = fake.entries.get(e.sourceId ?? "");
    expect(stored?.body.startsWith("Sells things.\n\n```infra-plane-service\n")).toBe(true);
    expect(stored?.body.trimEnd().endsWith("```")).toBe(true);
    expect(parseEntryBody(stored?.body ?? "")).toMatchObject({ ok: true });
  });

  it("adds an about relation to the one Compose service resource with that name", async () => {
    const c = make();
    fake.resources = [
      {
        id: "r1",
        kind: "compose_service",
        ref: "stacks/shop/compose.yaml#shop",
        scope: "repo:iac",
        title: "compose_service:shop",
      },
      {
        id: "r2",
        kind: "compose_service",
        ref: "stacks/shop/compose.yaml#worker",
        scope: "repo:iac",
        title: "compose_service:worker",
      },
      {
        id: "r3",
        kind: "compose_stack",
        ref: "stacks/shop#shop",
        scope: "repo:iac",
        title: "compose_stack:shop",
      },
    ];
    const e = await c.put(input("shop"), null, null, soon());
    expect(fake.calls.find((x) => x.tool === "list_resources")?.args).toMatchObject({
      kind: "compose_service",
    });
    expect(fake.entries.get(e.sourceId ?? "")?.relations).toEqual([
      {
        predicate: "about",
        object_kind: "compose_service",
        object_ref: "stacks/shop/compose.yaml#shop",
      },
    ]);
  });

  it("adds no relation when no Compose service matches, or two do, or the lookup fails", async () => {
    let c = make();
    let e = await c.put(input("shop"), null, null, soon());
    expect(fake.entries.get(e.sourceId ?? "")?.relations).toEqual([]);
    await fake.close();

    c = make();
    fake.resources = ["a/compose.yaml#shop", "b/compose.yaml#shop"].map((ref, i) => ({
      id: `r${i}`,
      kind: "compose_service",
      ref,
      scope: "repo:iac",
      title: "compose_service:shop",
    }));
    e = await c.put(input("shop"), null, null, soon());
    expect(fake.entries.get(e.sourceId ?? "")?.relations).toEqual([]);
    await fake.close();

    c = make();
    fake.failNext("list_resources", "boom");
    e = await c.put(input("shop"), null, null, soon());
    expect(fake.entries.get(e.sourceId ?? "")?.relations).toEqual([]);
  });

  it("updates by re-reading first, then writes version + 1 with the tags kept", async () => {
    const c = make();
    const v1 = await c.put(input("shop"), null, null, soon());
    fake.calls.length = 0;
    const v2 = await c.put(input("shop", "Changed."), v1.version, "operator:bob", soon());
    expect(v2.version).toBe(2);
    expect(fake.calls.map((x) => x.tool)).toEqual([
      "get_knowledge_by_tag",
      "get_knowledge",
      "list_resources",
      "update_knowledge",
    ]);
    const stored = fake.entries.get(v1.sourceId ?? "");
    expect(stored?.tags).toEqual([CATALOG_TAG, serviceTag("shop")]);
    expect(stored?.body.startsWith("Changed.")).toBe(true);
  });

  it("preserves operator text outside the block on update (D8), rewriting only purpose and block", async () => {
    const c = make();
    const v1 = await c.put(input("shop"), null, null, soon());
    const stored = fake.entries.get(v1.sourceId ?? "");
    if (!stored) throw new Error("missing");
    const at = stored.body.indexOf("```infra-plane-service");
    stored.body = `${stored.body.slice(0, at)}Operator note: see the runbook.\n\n${stored.body.slice(at)}\nTrailing remark.\n`;
    const v2 = await c.put(input("shop", "Changed."), v1.version, null, soon());
    const body = fake.entries.get(v1.sourceId ?? "")?.body ?? "";
    expect(
      body.startsWith("Changed.\n\nOperator note: see the runbook.\n\n```infra-plane-service"),
    ).toBe(true);
    expect(body).not.toContain("Sells things.");
    expect(body.endsWith("```\n\nTrailing remark.\n")).toBe(true);
    expect(parseEntryBody(body)).toMatchObject({
      ok: true,
      entry: { purpose: "Changed.", version: v2.version },
    });
  });

  it("refuses with Conflict, and writes nothing, when the entry was edited in Akashic", async () => {
    const c = make();
    const v1 = await c.put(input("shop"), null, null, soon());
    const stored = fake.entries.get(v1.sourceId ?? "");
    if (!stored) throw new Error("missing");
    // An operator edits the entry in Akashic: the block now says version 2.
    stored.body = renderEntryBody({ ...v1, version: 2, purpose: "Edited elsewhere." });
    fake.calls.length = 0;
    expect(await code(c.put(input("shop", "Mine."), v1.version, null, soon()))).toBe("Conflict");
    expect(fake.calls.some((x) => x.tool === "update_knowledge")).toBe(false);
    expect((await c.get("shop", soon()))?.purpose).toBe("Edited elsewhere.");
  });

  it("lists with one tag lookup and one read per entry, and reports why an entry is unreadable", async () => {
    const c = make();
    await c.put(input("shop"), null, null, soon());
    fake.seed({
      title: "Service: a",
      body: "```infra-plane-service\n{not json\n```",
      tags: [CATALOG_TAG, serviceTag("a")],
    });
    fake.seed({
      title: "Service: b",
      body: renderEntryBody({
        ...input("other"),
        version: 1,
        updatedAt: new Date(),
        updatedBy: null,
        sourceId: null,
      }),
      tags: [CATALOG_TAG, serviceTag("b")],
    });
    fake.calls.length = 0;
    const list = await c.list(soon());
    expect(fake.calls[0]).toEqual({ tool: "get_knowledge_by_tag", args: { tag: CATALOG_TAG } });
    expect(fake.calls.filter((x) => x.tool === "get_knowledge")).toHaveLength(3);
    expect(list.entries.map((e) => e.name)).toEqual(["shop"]);
    expect(list.unreadable.map((u) => u.reason).sort()).toEqual([
      "block is not valid JSON",
      "name does not match the entry's tag",
    ]);
  });

  it("lists no entries, and the first put succeeds, when the tag lookup answers entries: null", async () => {
    const c = make();
    fake.nullWhenEmpty = true;
    expect(await c.list(soon())).toEqual({ entries: [], unreadable: [] });
    expect(await c.get("shop", soon())).toBeNull();
    const e = await c.put(input("shop"), null, null, soon());
    expect(e.version).toBe(1);
    expect((await c.list(soon())).entries.map((x) => x.name)).toEqual(["shop"]);
  });

  it("reads the last fenced block, so a fence quoted in the purpose cannot take its place", () => {
    const body = renderEntryBody({
      ...input("shop", "Quote:\n```infra-plane-service\n{}\n```"),
      version: 1,
      updatedAt: new Date("2026-01-01T00:00:00Z"),
      updatedBy: null,
      sourceId: null,
    });
    const r = parseEntryBody(body);
    expect(r.ok).toBe(true);
  });

  it("maps an error result to Invalid without echoing Akashic's text, and never writes read-only", async () => {
    const c = make();
    fake.failNext("add_knowledge", "secret-detail-from-akashic");
    const err = await c.put(input("shop"), null, null, soon()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PortError);
    expect((err as PortError).code).toBe("Invalid");
    expect((err as PortError).message).not.toContain("secret-detail");

    const ro = make({ readOnly: true });
    await ro.list(soon());
    expect(await code(ro.put(input("shop"), null, null, soon()))).toBe("Unsupported");
    expect(
      fake.calls.some((x) => x.tool === "add_knowledge" || x.tool === "update_knowledge"),
    ).toBe(false);
  });
});

describe("catalog-akashic dependsOn (spec 055)", () => {
  const links = [
    { service: "proxy", label: "routes to" },
    { service: "not-in-catalog", label: "calls" },
  ];

  it("writes dependsOn inside the fenced block and reads it back", async () => {
    const c = make();
    const e = await c.put({ ...input("shop"), dependsOn: links }, null, null, soon());
    const body = fake.entries.get(e.sourceId ?? "")?.body ?? "";
    expect(body).toContain('"dependsOn"');
    const parsed = parseEntryBody(body);
    expect(parsed.ok && parsed.entry.dependsOn).toEqual(links);
    expect((await c.get("shop", soon()))?.dependsOn).toEqual(links);
  });

  it("keeps operator text outside the block when dependsOn changes", async () => {
    const c = make();
    const v1 = await c.put(input("shop"), null, null, soon());
    const stored = fake.entries.get(v1.sourceId ?? "");
    if (!stored) throw new Error("no entry");
    stored.body = `Operator note above.\n\n${stored.body}\nOperator note below.\n`;
    const v2 = await c.put({ ...input("shop"), dependsOn: links }, v1.version, null, soon());
    const body = fake.entries.get(v2.sourceId ?? "")?.body ?? "";
    expect(body).toContain("Operator note below.");
    expect((await c.get("shop", soon()))?.dependsOn).toEqual(links);
  });

  it("reads a block written before dependsOn as empty, and stores empty for an input without it", async () => {
    const c = make();
    const e = await c.put(input("shop"), null, null, soon());
    const stored = fake.entries.get(e.sourceId ?? "");
    if (!stored) throw new Error("no entry");
    stored.body = stored.body.replace(/\n\s*"dependsOn": \[\],?/, "");
    expect(stored.body).not.toContain("dependsOn");
    expect((await c.get("shop", soon()))?.dependsOn).toEqual([]);
    expect(e.dependsOn).toEqual([]);
  });
});
