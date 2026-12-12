// T008: list_services, get_service, get_coverage (read) and update_service (record, operator only):
// tool-set gating, bodies, refusals and audit.
import { describe, expect, it } from "vitest";
import {
  type AuditInput,
  type CatalogEntry,
  type CatalogList,
  createCatalogService,
  createCoverageService,
  DEFAULT_AGENT_TOOL_SET,
  invokeOperation,
  OPERATOR_ONLY_OPERATIONS,
  type OperationServices,
  operationRegistry,
  PortError,
  portFeatures,
  resolveToolSet,
  type ServiceCatalogPort,
} from "../src/index.js";

const NOW = new Date("2026-12-11T12:00:00.000Z");
const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;
const agent = { kind: "agent", keyId: "k1" } as const;

const stored = (name: string): CatalogEntry => ({
  name,
  displayName: null,
  purpose: "Sells things.",
  placement: null,
  docs: [{ title: "Runbook", ref: "https://wiki.example.internal/shop" }],
  backup: null,
  notes: "",
  version: 1,
  updatedAt: NOW,
  updatedBy: null,
  sourceId: null,
});

const setup = (opts: { write?: boolean; configured?: boolean } = {}) => {
  const entries: AuditInput[] = [];
  const data = [stored("shop")];
  const port: ServiceCatalogPort = {
    name: "cat",
    kind: "stub",
    capabilities: () => ({ write: opts.write ?? true }),
    list: async (): Promise<CatalogList> => ({ entries: data, unreadable: [] }),
    get: async (n) => data.find((e) => e.name === n) ?? null,
    put: async (e, expected, actor) => {
      const cur = data.find((x) => x.name === e.name);
      if (expected === null && cur) throw new PortError("Exists", "exists");
      if (expected !== null && !cur) throw new PortError("NotFound", "gone");
      if (cur && cur.version !== expected) throw new PortError("Conflict", "stale");
      const next = { ...stored(e.name), ...e, version: (cur?.version ?? 0) + 1, updatedBy: actor };
      if (cur) data.splice(data.indexOf(cur), 1);
      data.push(next);
      return next;
    },
  };
  const catalog = createCatalogService(port, { clock: () => NOW });
  const services = {
    audit: {
      record: async (input: AuditInput) => {
        entries.push(input);
        return input as never;
      },
    },
    ...(opts.configured === false
      ? {}
      : { catalog, coverage: createCoverageService({ catalog, clock: () => NOW }) }),
  } as unknown as OperationServices;
  const call = (id: string, input: unknown, actor: typeof agent | typeof operator = operator) =>
    invokeOperation(operationRegistry, id, input, { services, actor, surface: "mcp" });
  return { call, entries, data };
};

const fields = {
  displayName: "The shop",
  purpose: "Sells more things.",
  placement: { stack: "docker-example-01/shop" },
  docs: [],
  backup: null,
  notes: "",
};

describe("catalog operations", () => {
  it("read operations are effect read, need a catalog, and are in the agent set", () => {
    for (const id of ["list_services", "get_service", "get_coverage"]) {
      const op = operationRegistry.get(id);
      expect(op?.effect).toBe("read");
      expect(op?.hints?.readOnly).toBe(true);
      expect(op?.requires).toEqual({ port: "catalog", feature: "configured" });
      expect(DEFAULT_AGENT_TOOL_SET.operations).toContain(id);
    }
  });

  it("update_service is a record operation that needs a writable catalog, and is out of the agent set", () => {
    const op = operationRegistry.get("update_service");
    expect(op?.effect).toBe("record");
    expect(op?.hints?.readOnly).toBe(false);
    expect(op?.requires).toEqual({ port: "catalog", feature: "write" });
    expect(OPERATOR_ONLY_OPERATIONS).toContain("update_service");
    expect(DEFAULT_AGENT_TOOL_SET.operations).not.toContain("update_service");
  });

  it("are offered only when a catalog is configured, and update_service only when it can write", () => {
    const hv = { capabilities: () => ({ taskLog: true }) } as never;
    const ids = (catalog?: { writable: () => boolean }) =>
      resolveToolSet(
        operationRegistry,
        { id: "all", operations: operationRegistry.list.map((o) => o.id) },
        portFeatures({ hypervisor: hv, ...(catalog ? { catalog: catalog as never } : {}) }),
      ).map((o) => o.id);
    expect(ids()).not.toContain("list_services");
    expect(ids({ writable: () => false })).toContain("list_services");
    expect(ids({ writable: () => false })).not.toContain("update_service");
    expect(ids({ writable: () => true })).toContain("update_service");
  });

  it("list_services serves the entries with read time and is audited", async () => {
    const { call, entries } = setup();
    const r = await call("list_services", {}, agent);
    if (r.kind !== "ok") throw new Error(`expected ok, got ${r.kind}`);
    const out = r.value as {
      entries: { name: string; updatedAt: string }[];
      readAt: string;
      unreachable: null;
    };
    expect(out.entries.map((e) => e.name)).toEqual(["shop"]);
    expect(out.entries[0]?.updatedAt).toBe(NOW.toISOString());
    expect(out.readAt).toBe(NOW.toISOString());
    expect(entries.map((e) => [e.tool, e.outcome])).toEqual([
      ["list_services", "allowed"],
      ["list_services", "succeeded"],
    ]);
  });

  it("get_service serves one entry, or refuses with catalog.not_found", async () => {
    const { call } = setup();
    const ok = await call("get_service", { name: "shop" }, agent);
    if (ok.kind !== "ok") throw new Error("expected ok");
    expect((ok.value as { name: string }).name).toBe("shop");
    const missing = await call("get_service", { name: "nope" }, agent);
    expect(missing).toMatchObject({ kind: "refused", code: "catalog.not_found" });
    expect((await call("get_service", { name: "Bad Name" }, agent)).kind).toBe("invalid");
  });

  it("get_coverage serves the matrix", async () => {
    const { call } = setup();
    const r = await call("get_coverage", {}, agent);
    if (r.kind !== "ok") throw new Error("expected ok");
    const out = r.value as { columns: string[]; rows: { service: string }[] };
    expect(out.columns).toEqual(["documented"]);
    expect(out.rows.map((x) => x.service)).toEqual(["shop"]);
  });

  it("update_service saves as the operator, bumps the version, and audits the service", async () => {
    const { call, entries, data } = setup();
    const r = await call("update_service", { name: "shop", ...fields, expectedVersion: 1 });
    if (r.kind !== "ok") throw new Error(`expected ok, got ${r.kind}`);
    expect(r.value).toMatchObject({
      name: "shop",
      version: 2,
      purpose: "Sells more things.",
      updatedBy: "operator:https://idp.test|op-1",
    });
    expect(data[0]?.version).toBe(2);
    expect(entries[0]?.target).toEqual({ service: "shop" });
    expect(entries.at(-1)?.outcome).toBe("succeeded");
  });

  it("update_service creates with a null expected version", async () => {
    const { call } = setup();
    const r = await call("update_service", { name: "blog", ...fields, expectedVersion: null });
    if (r.kind !== "ok") throw new Error("expected ok");
    expect(r.value).toMatchObject({ name: "blog", version: 1 });
  });

  it("update_service refuses an agent, a stale version, a taken name and a bad field", async () => {
    const { call, entries, data } = setup();
    const byAgent = await call(
      "update_service",
      { name: "shop", ...fields, expectedVersion: 1 },
      agent,
    );
    expect(byAgent).toMatchObject({ kind: "refused", code: "not-operator" });
    expect(entries.at(-1)?.outcome).toBe("refused");
    expect(data[0]?.version).toBe(1);
    expect(
      await call("update_service", { name: "shop", ...fields, expectedVersion: 7 }),
    ).toMatchObject({
      kind: "refused",
      code: "catalog.conflict",
    });
    expect(
      await call("update_service", { name: "shop", ...fields, expectedVersion: null }),
    ).toMatchObject({
      kind: "refused",
      code: "catalog.conflict",
    });
    expect(
      (
        await call("update_service", {
          name: "shop",
          ...fields,
          purpose: "x".repeat(501),
          expectedVersion: 1,
        })
      ).kind,
    ).toBe("invalid");
  });

  it("update_service refuses a read-only catalog", async () => {
    const { call } = setup({ write: false });
    expect(
      await call("update_service", { name: "shop", ...fields, expectedVersion: 1 }),
    ).toMatchObject({
      kind: "refused",
      code: "catalog.read_only",
    });
  });

  it("refuses cleanly when called without a catalog", async () => {
    const { call } = setup({ configured: false });
    expect((await call("list_services", {}, agent)).kind).toBe("refused");
    expect((await call("get_coverage", {}, agent)).kind).toBe("refused");
    expect(
      (await call("update_service", { name: "shop", ...fields, expectedVersion: 1 })).kind,
    ).toBe("refused");
  });
});
