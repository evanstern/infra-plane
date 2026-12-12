// Spec 065 T001: list_expiry (read, offered to agents when a source is configured) and
// expiry_windows_set (record, operator only, preview and inverse, audited, conflict on a stale
// version).
import { describe, expect, it } from "vitest";
import {
  type AuditInput,
  createExpiryService,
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
import { certItem, createStubExpiry, DAY } from "./support/stub-expiry.js";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;
const agent = { kind: "agent", keyId: "k1" } as const;

const setup = async () => {
  const entries: AuditInput[] = [];
  const src = createStubExpiry(
    "tls-a",
    [
      certItem("tls-a", "wiki.example.internal", new Date(NOW.getTime() + 5 * DAY), "vm:9001"),
      certItem("tls-a", "www.example.internal", new Date(NOW.getTime() + 90 * DAY)),
      {
        id: "tls-a:domain:example.internal",
        kind: "domain",
        subject: "example.internal",
        entity: null,
        notAfter: new Date(NOW.getTime() + 20 * DAY),
        detail: "d",
      },
    ],
    [{ id: "tls-a:tunnel:node-example", subject: "node-example", online: true, lastSeen: NOW }],
  );
  const expiry = createExpiryService({
    store: createMiniStore(),
    clock: () => NOW,
    sources: [src],
  });
  await expiry.collect(new Date(NOW.getTime() + 600_000));
  const services = {
    clock: () => NOW,
    audit: {
      record: async (input: AuditInput) => {
        entries.push(input);
        return input as never;
      },
    },
    expiry,
  } as unknown as OperationServices;
  const call = (id: string, input: unknown, actor: typeof agent | typeof operator = operator) =>
    invokeOperation(operationRegistry, id, input, { services, actor, surface: "mcp" });
  return { call, entries, services, expiry };
};

describe("registration", () => {
  it("list_expiry is a read operation offered to agents and the investigator", () => {
    const op = operationRegistry.get("list_expiry");
    expect(op?.effect).toBe("read");
    expect(op?.hints?.readOnly).toBe(true);
    expect(op?.requires).toEqual({ port: "expiry", feature: "configured" });
    expect(DEFAULT_AGENT_TOOL_SET.operations).toContain("list_expiry");
    expect(INVESTIGATOR_TOOL_SET.operations).toContain("list_expiry");
  });

  it("expiry_windows_set is a record operation with a preview and an inverse, operator only", () => {
    const op = operationRegistry.get("expiry_windows_set");
    expect(op?.effect).toBe("record");
    expect(typeof op?.preview).toBe("function");
    expect(op?.inverse?.operation).toBe("expiry_windows_set");
    expect(OPERATOR_ONLY_OPERATIONS).toContain("expiry_windows_set");
    expect(DEFAULT_AGENT_TOOL_SET.operations).not.toContain("expiry_windows_set");
    expect(INVESTIGATOR_TOOL_SET.operations).not.toContain("expiry_windows_set");
  });

  it("is offered only with an expiry service", () => {
    const hv = { capabilities: () => ({ taskLog: true }) } as never;
    const ids = (withExpiry: boolean) =>
      resolveToolSet(
        operationRegistry,
        { id: "all", operations: operationRegistry.list.map((o) => o.id) },
        portFeatures({ hypervisor: hv, ...(withExpiry ? { expiry: {} as never } : {}) }),
      ).map((o) => o.id);
    expect(ids(false)).not.toContain("list_expiry");
    expect(ids(false)).not.toContain("expiry_windows_set");
    expect(ids(true)).toContain("list_expiry");
    expect(ids(true)).toContain("expiry_windows_set");
  });
});

describe("list_expiry", () => {
  const value = (r: unknown) =>
    (r as { value: { items: { subject: string }[]; tunnels: unknown[]; windows: unknown } }).value;

  it("lists items soonest first with states, the tunnels and the windows, audited", async () => {
    const { call, entries } = await setup();
    const res = await call("list_expiry", {}, agent);
    expect(res).toMatchObject({ kind: "ok" });
    expect(value(res).items.map((i) => i.subject)).toEqual([
      "wiki.example.internal:443",
      "example.internal",
      "www.example.internal:443",
    ]);
    expect(value(res).items[0]).toMatchObject({
      state: "expiring",
      daysLeft: 5,
      entity: "vm:9001",
    });
    expect(value(res).tunnels).toHaveLength(1);
    expect(entries.at(-1)).toMatchObject({ tool: "list_expiry", outcome: "succeeded" });
  });

  it("filters by kind, entity and withinDays", async () => {
    const { call } = await setup();
    expect(
      value(await call("list_expiry", { kind: "domain" })).items.map((i) => i.subject),
    ).toEqual(["example.internal"]);
    expect(value(await call("list_expiry", { entity: "vm:9001" })).items).toHaveLength(1);
    expect(value(await call("list_expiry", { withinDays: 30 })).items).toHaveLength(2);
    const tunnels = value(await call("list_expiry", { kind: "tunnel" }));
    expect(tunnels.items).toEqual([]);
    expect(tunnels.tunnels).toHaveLength(1);
    expect((await call("list_expiry", { kind: "nonsense" })).kind).toBe("invalid");
  });
});

describe("expiry_windows_set", () => {
  const set = { expectedVersion: null, windows: { domain: { noticeDays: 60 } } };

  it("writes an audited record by the operator", async () => {
    const { call, entries, expiry } = await setup();
    expect(await call("expiry_windows_set", set)).toMatchObject({ kind: "ok" });
    expect((await expiry.windows()).effective.domain.noticeDays).toBe(60);
    expect(entries.filter((e) => e.outcome === "succeeded").map((e) => e.tool)).toEqual([
      "expiry_windows_set",
    ]);
  });

  it("refuses an agent with not-operator, audited as refused", async () => {
    const { call, entries } = await setup();
    expect(await call("expiry_windows_set", set, agent)).toMatchObject({
      kind: "refused",
      code: "not-operator",
    });
    expect(entries.at(-1)?.outcome).toBe("refused");
  });

  it("refuses a stale version as expiry.conflict, and invalid windows as expiry.invalid or invalid", async () => {
    const { call } = await setup();
    await call("expiry_windows_set", set);
    expect(await call("expiry_windows_set", set)).toMatchObject({
      kind: "refused",
      code: "expiry.conflict",
    });
    expect(
      await call("expiry_windows_set", {
        expectedVersion: 1,
        windows: { domain: { noticeDays: 3 } },
      }),
    ).toMatchObject({
      kind: "refused",
      code: "expiry.invalid",
    });
    expect(
      (
        await call("expiry_windows_set", {
          expectedVersion: 1,
          windows: { domain: { noticeDays: 0 } },
        })
      ).kind,
    ).toBe("invalid");
  });

  it("previews read the record and write nothing", async () => {
    const { services, expiry } = await setup();
    const op = operationRegistry.get("expiry_windows_set");
    const preview = await op?.preview?.({ services, actor: operator }, set);
    expect(preview?.records).toMatchObject([{ kind: "expiry-windows", id: "expiry-windows" }]);
    expect((await expiry.windows()).version).toBeNull();
  });

  it("the inverse puts the previous overrides back", async () => {
    const { call, expiry } = await setup();
    const first = (await call("expiry_windows_set", set)) as {
      kind: "ok";
      value: Record<string, unknown>;
    };
    const inverse = operationRegistry.get("expiry_windows_set")?.inverse;
    const undo = inverse?.input(set, first.value) as {
      expectedVersion: number | null;
      windows: unknown;
    };
    expect(undo).toEqual({ expectedVersion: 1, windows: {} });
    expect(await call("expiry_windows_set", undo)).toMatchObject({ kind: "ok" });
    expect((await expiry.windows()).effective.domain.noticeDays).toBe(30);
    // And undoing the clear restores the override.
    const second = (await call("expiry_windows_set", {
      expectedVersion: null,
      windows: { domain: { noticeDays: 90 } },
    })) as { kind: "ok"; value: Record<string, unknown> };
    expect(second.kind).toBe("ok");
    expect((await expiry.windows()).effective.domain.noticeDays).toBe(90);
  });
});
