// Spec 064 T001: host_access_list (read, offered to agents) and the four writes (record, operator
// only, with a preview and an inverse, audited, conflict on a stale version).
import { describe, expect, it } from "vitest";
import {
  type AuditInput,
  createHostAccessService,
  createReadOnlyHostAccess,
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
const WRITES = [
  "host_access_set",
  "host_access_disable",
  "host_access_enable",
  "host_access_reset",
];
const LINE = `vm-5.example.internal ssh-ed25519 ${"C".repeat(43)}`;

const body = {
  entity: "vm:9005",
  expectedVersion: null,
  address: "vm-5.example.internal",
  hygiene: { user: "ip-hygiene", keyRef: { kind: "env", name: "IP_KEY_HYGIENE" } },
  knownHosts: [LINE],
};

const setup = (readOnly = false) => {
  const entries: AuditInput[] = [];
  const hostAccess = readOnly
    ? createReadOnlyHostAccess()
    : createHostAccessService({
        store: createMiniStore(),
        clock: () => NOW,
        readEnv: () => "x",
      });
  const services = {
    audit: {
      record: async (input: AuditInput) => {
        entries.push(input);
        return input as never;
      },
    },
    hostAccess,
  } as unknown as OperationServices;
  const call = (id: string, input: unknown, actor: typeof agent | typeof operator = operator) =>
    invokeOperation(operationRegistry, id, input, { services, actor, surface: "mcp" });
  return { call, entries, services };
};

describe("registration", () => {
  it("host_access_list is a read operation offered to agents", () => {
    const op = operationRegistry.get("host_access_list");
    expect(op?.effect).toBe("read");
    expect(op?.hints?.readOnly).toBe(true);
    expect(op?.requires).toEqual({ port: "hostAccess", feature: "configured" });
    expect(DEFAULT_AGENT_TOOL_SET.operations).toContain("host_access_list");
    expect(INVESTIGATOR_TOOL_SET.operations).toContain("host_access_list");
  });

  it("the four writes are record operations that declare a preview and an inverse, operator only", () => {
    for (const id of WRITES) {
      const op = operationRegistry.get(id);
      expect(op?.effect).toBe("record");
      expect(op?.requires).toEqual({ port: "hostAccess", feature: "write" });
      expect(typeof op?.preview).toBe("function");
      expect(op?.inverse).toBeDefined();
      expect(OPERATOR_ONLY_OPERATIONS).toContain(id);
      expect(DEFAULT_AGENT_TOOL_SET.operations).not.toContain(id);
      expect(INVESTIGATOR_TOOL_SET.operations).not.toContain(id);
    }
  });

  it("every inverse names a registered record operation", () => {
    for (const id of WRITES) {
      const inv = operationRegistry.get(id)?.inverse?.operation;
      expect(WRITES).toContain(inv);
    }
  });

  it("is offered only with the host access service, and the writes only when it can write", () => {
    const hv = { capabilities: () => ({ taskLog: true }) } as never;
    const ids = (hostAccess?: { readOnly: boolean }) =>
      resolveToolSet(
        operationRegistry,
        { id: "all", operations: operationRegistry.list.map((o) => o.id) },
        portFeatures({
          hypervisor: hv,
          ...(hostAccess ? { hostAccess: hostAccess as never } : {}),
        }),
      ).map((o) => o.id);
    expect(ids()).not.toContain("host_access_list");
    expect(ids({ readOnly: true })).toContain("host_access_list");
    for (const id of WRITES) expect(ids({ readOnly: true })).not.toContain(id);
    for (const id of WRITES) expect(ids({ readOnly: false })).toContain(id);
  });
});

describe("host_access_list and the writes", () => {
  it("lists the effective hosts and is audited", async () => {
    const { call, entries } = setup();
    expect(await call("host_access_set", body)).toMatchObject({ kind: "ok" });
    const res = await call("host_access_list", {}, agent);
    expect(res).toMatchObject({ kind: "ok" });
    const out = (res as { kind: "ok"; value: { hosts: { entity: string; status: string }[] } })
      .value;
    expect(out.hosts).toMatchObject([{ entity: "vm:9005", status: "ok" }]);
    expect(entries.at(-1)).toMatchObject({ tool: "host_access_list", outcome: "succeeded" });
  });

  it("set, disable, enable and reset write audited records, each by the operator", async () => {
    const { call, entries } = setup();
    expect((await call("host_access_set", body)).kind).toBe("ok");
    expect((await call("host_access_disable", { entity: "vm:9005" })).kind).toBe("ok");
    expect((await call("host_access_enable", { entity: "vm:9005" })).kind).toBe("ok");
    expect((await call("host_access_reset", { entity: "vm:9005" })).kind).toBe("ok");
    const done = entries.filter((e) => e.outcome === "succeeded");
    expect(done.map((e) => e.tool)).toEqual([
      "host_access_set",
      "host_access_disable",
      "host_access_enable",
      "host_access_reset",
    ]);
    expect(entries.map((e) => e.outcome)).toContain("allowed");
    expect(done[0]?.target).toEqual({ entity: "vm:9005" });
  });

  it("refuses an agent with not-operator, audited as refused", async () => {
    const { call, entries } = setup();
    for (const id of WRITES) {
      const input = id === "host_access_set" ? body : { entity: "vm:9005" };
      expect(await call(id, input, agent)).toMatchObject({ kind: "refused", code: "not-operator" });
      expect(entries.at(-1)?.outcome).toBe("refused");
    }
  });

  it("refuses a stale version as host_access.conflict, and bad input as invalid", async () => {
    const { call } = setup();
    await call("host_access_set", body);
    expect(await call("host_access_set", { ...body, expectedVersion: 9 })).toMatchObject({
      kind: "refused",
      code: "host_access.conflict",
    });
    expect(await call("host_access_set", body)).toMatchObject({
      kind: "refused",
      code: "host_access.conflict",
    });
    expect((await call("host_access_set", { ...body, entity: "stack:a" })).kind).toBe("invalid");
    expect(
      (
        await call("host_access_set", {
          ...body,
          hygiene: { user: "u", keyRef: { kind: "env", name: "lower" } },
        })
      ).kind,
    ).toBe("invalid");
    expect(await call("host_access_disable", { entity: "vm:9999" })).toMatchObject({
      kind: "refused",
      code: "host_access.not_found",
    });
  });

  it("previews read the host and write nothing; an unknown host is not found", async () => {
    const { call, services } = setup();
    await call("host_access_set", body);
    for (const id of WRITES) {
      const op = operationRegistry.get(id);
      const input =
        id === "host_access_set" ? { ...body, expectedVersion: 1 } : { entity: "vm:9005" };
      const preview = await op?.preview?.({ services, actor: operator }, input);
      expect(preview?.records).toMatchObject([{ kind: "host-access", id: "vm:9005" }]);
      expect(preview?.summary).toContain("vm:9005");
    }
    const v = await services.hostAccess?.get("vm:9005");
    expect(v?.version).toBe(1);
    await expect(
      operationRegistry
        .get("host_access_reset")
        ?.preview?.({ services, actor: operator }, { entity: "vm:9999" }),
    ).rejects.toMatchObject({ code: "host_access.not_found" });
  });

  it("inverses undo: disable <-> enable, set -> reset, reset -> set with what it dropped", async () => {
    const { call } = setup();
    const set = operationRegistry.get("host_access_set");
    expect(set?.inverse?.input(body, {})).toEqual({ entity: "vm:9005" });
    expect(
      operationRegistry.get("host_access_disable")?.inverse?.input({ entity: "vm:9005" }, {}),
    ).toEqual({ entity: "vm:9005" });
    await call("host_access_set", body);
    const reset = (await call("host_access_reset", { entity: "vm:9005" })) as {
      kind: "ok";
      value: Record<string, unknown>;
    };
    const undo = operationRegistry
      .get("host_access_reset")
      ?.inverse?.input({ entity: "vm:9005" }, reset.value);
    expect(undo).toMatchObject({ entity: "vm:9005", expectedVersion: null, address: body.address });
    expect(await call("host_access_set", undo)).toMatchObject({ kind: "ok" });
    expect(await call("host_access_list", {})).toMatchObject({ kind: "ok" });
  });

  it("under the demo the list works and every write is refused read-only", async () => {
    const { call } = setup(true);
    expect(await call("host_access_list", {})).toMatchObject({ kind: "ok" });
    expect(await call("host_access_set", body)).toMatchObject({
      kind: "refused",
      code: "host_access.read_only",
    });
  });
});
