// Spec 123 T004: audit_export_status (read, offered to agents once an export is configured) and
// audit_export_set / audit_export_reset (record, operator only, with a preview and an inverse,
// audited, conflict on a stale version). No assist profile carries any of them.
import type { AuditExportConfig } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  ASSIST_PROFILES,
  type AuditInput,
  createAuditExportService,
  DEFAULT_AGENT_TOOL_SET,
  INVESTIGATOR_TOOL_SET,
  invokeOperation,
  OPERATOR_ONLY_OPERATIONS,
  type OperationServices,
  operationRegistry,
  portFeatures,
  resolveToolSet,
} from "../src/index.js";
import { createMiniStore } from "./support/mini-store.js";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;
const agent = { kind: "agent", keyId: "k1" } as const;
const WRITES = ["audit_export_set", "audit_export_reset"];

const file: AuditExportConfig = {
  adapter: "otlp-http",
  endpoint: "https://collector.example.internal:4318",
  headers: [{ name: "Authorization", env: "EXPORT_TOKEN" }],
  serviceName: "infra-plane",
  intervalSec: 60,
  settleSec: 120,
  batchRows: 500,
  backfill: false,
  enabled: true,
};

const setup = (fileConfig: AuditExportConfig | null = null) => {
  const entries: AuditInput[] = [];
  const auditExport = createAuditExportService({
    store: createMiniStore(),
    clock: () => NOW,
    file: fileConfig,
    content: "off",
    build: () => ({ kind: "fake", export: async (s) => ({ ok: true, accepted: s.length }) }),
    headerSet: () => true,
  });
  const services = {
    audit: {
      record: async (input: AuditInput) => {
        entries.push(input);
        return input as never;
      },
    },
    auditExport,
  } as unknown as OperationServices;
  const call = (id: string, input: unknown, actor: typeof agent | typeof operator = operator) =>
    invokeOperation(operationRegistry, id, input, { services, actor, surface: "mcp" });
  return { call, entries, services, auditExport };
};

const body = {
  expectedVersion: null,
  endpoint: "https://collector.example.internal:4318",
  headers: [{ name: "Authorization", env: "EXPORT_TOKEN", prefix: "Bearer " }],
};

describe("registration", () => {
  it("audit_export_status is a read offered to agents", () => {
    const op = operationRegistry.get("audit_export_status");
    expect(op?.effect).toBe("read");
    expect(op?.requires).toEqual({ port: "auditExport", feature: "configured" });
    expect(DEFAULT_AGENT_TOOL_SET.operations).toContain("audit_export_status");
    expect(INVESTIGATOR_TOOL_SET.operations).toContain("audit_export_status");
  });

  it("the writes are operator-only record operations with a preview and an inverse", () => {
    for (const id of WRITES) {
      const op = operationRegistry.get(id);
      expect(op?.effect).toBe("record");
      expect(typeof op?.preview).toBe("function");
      expect(op?.inverse).toBeDefined();
      expect(OPERATOR_ONLY_OPERATIONS).toContain(id);
      expect(DEFAULT_AGENT_TOOL_SET.operations).not.toContain(id);
      expect(INVESTIGATOR_TOOL_SET.operations).not.toContain(id);
    }
    expect(operationRegistry.get("audit_export_set")?.inverse?.operation).toBe(
      "audit_export_reset",
    );
    expect(operationRegistry.get("audit_export_reset")?.inverse?.operation).toBe(
      "audit_export_set",
    );
  });

  it("is in no assist profile: no read, no write", () => {
    for (const p of ASSIST_PROFILES) {
      for (const id of ["audit_export_status", ...WRITES]) {
        expect(p.tools, `${p.id} ${id}`).not.toContain(id);
        expect(p.writes.records, `${p.id} ${id}`).not.toContain(id);
      }
    }
  });

  it("audit_export_status is offered only once the file or the app holds settings", () => {
    const hv = { capabilities: () => ({ taskLog: true }) } as never;
    const ids = (auditExport?: ReturnType<typeof setup>["auditExport"]) =>
      resolveToolSet(
        operationRegistry,
        { id: "all", operations: operationRegistry.list.map((o) => o.id) },
        portFeatures({ hypervisor: hv, ...(auditExport ? { auditExport } : {}) }),
      ).map((o) => o.id);
    expect(ids()).not.toContain("audit_export_status");
    const bare = setup();
    expect(ids(bare.auditExport)).not.toContain("audit_export_status");
    for (const id of WRITES) expect(ids(bare.auditExport)).toContain(id);
    expect(ids(setup(file).auditExport)).toContain("audit_export_status");
  });
});

describe("the operations", () => {
  it("set, status and reset are audited, the writes by the operator", async () => {
    const { call, entries } = setup();
    expect((await call("audit_export_set", body)).kind).toBe("ok");
    const status = await call("audit_export_status", {}, agent);
    expect(status).toMatchObject({
      kind: "ok",
      value: {
        origin: "app",
        headers: [{ name: "Authorization", reference: "env:EXPORT_TOKEN", set: true }],
      },
    });
    expect((await call("audit_export_reset", {})).kind).toBe("ok");
    const done = entries.filter((e) => e.outcome === "succeeded");
    expect(done.map((e) => e.tool)).toEqual([
      "audit_export_set",
      "audit_export_status",
      "audit_export_reset",
    ]);
    expect(done[0]?.target).toEqual({ setting: "audit-export" });
    expect(done.map((e) => e.kind)).toEqual(["change", "read", "change"]);
  });

  it("refuses a header that carries a value instead of a reference", async () => {
    const { call } = setup();
    const r = await call("audit_export_set", {
      ...body,
      headers: [{ name: "Authorization", value: "Bearer abc" }],
    });
    expect(r.kind).not.toBe("ok");
  });

  it("refuses an agent on a write", async () => {
    const { call, entries } = setup();
    for (const id of WRITES) expect((await call(id, body, agent)).kind).not.toBe("ok");
    expect(entries.some((e) => e.outcome === "succeeded")).toBe(false);
  });

  it("a stale version is audit_export.conflict", async () => {
    const { call } = setup();
    await call("audit_export_set", body);
    expect(JSON.stringify(await call("audit_export_set", body))).toContain("audit_export.conflict");
  });

  it("the reset inverse puts the dropped fields back", async () => {
    const { call } = setup();
    await call("audit_export_set", body);
    const removed = await call("audit_export_reset", {});
    const inv = operationRegistry
      .get("audit_export_reset")
      ?.inverse?.input({}, (removed as { value: unknown }).value as never);
    expect(inv).toMatchObject({ expectedVersion: null, endpoint: body.endpoint });
  });

  it("the preview reads the record state", async () => {
    const { services } = setup();
    const ctx = { services, actor: operator, surface: "mcp" } as never;
    await expect(
      operationRegistry.get("audit_export_set")?.preview?.(ctx, body as never),
    ).resolves.toMatchObject({ records: [{ kind: "audit-export", state: "new" }] });
  });
});
