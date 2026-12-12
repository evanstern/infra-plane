// Spec 081 D3 and SC2: backup_skip_list (read, offered to agents) and the two writes (record,
// operator only, with a preview and an inverse, audited); each write's inverse restores the list.
import { describe, expect, it } from "vitest";
import {
  type AuditInput,
  createBackupSkipService,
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
const WRITES = ["backup_skip_set", "backup_skip_remove"];

const setup = () => {
  const entries: AuditInput[] = [];
  const backupSkip = createBackupSkipService({
    store: createMiniStore(),
    clock: () => NOW,
    fileEntries: [{ vmid: 101, disk: "scsi1", reason: "scratch disk" }],
  });
  const services = {
    audit: {
      record: async (input: AuditInput) => {
        entries.push(input);
        return input as never;
      },
    },
    backupSkip,
  } as unknown as OperationServices;
  const call = (id: string, input: unknown, actor: typeof agent | typeof operator = operator) =>
    invokeOperation(operationRegistry, id, input, { services, actor, surface: "mcp" });
  return { call, entries, services };
};

const listOf = async (call: ReturnType<typeof setup>["call"]) =>
  (
    (await call("backup_skip_list", {}, agent)) as unknown as {
      value: { entries: { id: string; reason: string; enabled: boolean; reasonSource: string }[] };
    }
  ).value.entries.map((e) => ({
    id: e.id,
    reason: e.reason,
    enabled: e.enabled,
    reasonSource: e.reasonSource,
  }));

describe("registration", () => {
  it("backup_skip_list is a read operation offered to agents", () => {
    const op = operationRegistry.get("backup_skip_list");
    expect(op?.effect).toBe("read");
    expect(op?.hints?.readOnly).toBe(true);
    expect(DEFAULT_AGENT_TOOL_SET.operations).toContain("backup_skip_list");
    expect(INVESTIGATOR_TOOL_SET.operations).toContain("backup_skip_list");
  });

  it("the writes are record operations with a preview and an inverse, operator only", () => {
    for (const id of WRITES) {
      const op = operationRegistry.get(id);
      expect(op?.effect).toBe("record");
      expect(typeof op?.preview).toBe("function");
      expect(WRITES).toContain(op?.inverse?.operation);
      expect(OPERATOR_ONLY_OPERATIONS).toContain(id);
      expect(DEFAULT_AGENT_TOOL_SET.operations).not.toContain(id);
      expect(INVESTIGATOR_TOOL_SET.operations).not.toContain(id);
    }
  });

  it("is offered with the service", () => {
    const hv = { capabilities: () => ({ taskLog: true }) } as never;
    const ids = (backupSkip?: object) =>
      resolveToolSet(
        operationRegistry,
        { id: "all", operations: operationRegistry.list.map((o) => o.id) },
        portFeatures({
          hypervisor: hv,
          ...(backupSkip ? { backupSkip: backupSkip as never } : {}),
        }),
      ).map((o) => o.id);
    expect(ids()).not.toContain("backup_skip_list");
    expect(ids({})).toContain("backup_skip_list");
  });
});

describe("the operations", () => {
  it("list, set and remove work and are audited", async () => {
    const { call, entries } = setup();
    expect(await listOf(call)).toEqual([
      { id: "101:scsi1", reason: "scratch disk", enabled: true, reasonSource: "file" },
    ]);
    expect(
      (
        await call("backup_skip_set", {
          vmid: 102,
          disk: "virtio0",
          reason: "card",
          expectedVersion: null,
        })
      ).kind,
    ).toBe("ok");
    expect((await call("backup_skip_remove", { vmid: 101, disk: "scsi1" })).kind).toBe("ok");
    const done = entries.filter((e) => e.outcome === "succeeded");
    expect(done.map((e) => e.tool)).toEqual([
      "backup_skip_list",
      "backup_skip_set",
      "backup_skip_remove",
    ]);
    expect(done[1]?.target).toEqual({ vmid: 102, disk: "virtio0" });
  });

  it("refuses an agent for the writes", async () => {
    const { call } = setup();
    expect(
      await call("backup_skip_set", { vmid: 102, disk: "virtio0", reason: "x" }, agent),
    ).toMatchObject({ kind: "refused", code: "not-operator" });
    expect(await call("backup_skip_remove", { vmid: 101, disk: "scsi1" }, agent)).toMatchObject({
      kind: "refused",
      code: "not-operator",
    });
  });

  it("rejects a disk that is not a disk key, so no command is built from it", async () => {
    const { call } = setup();
    expect(
      (await call("backup_skip_set", { vmid: 102, disk: "scsi1; rm -rf /", reason: "x" })).kind,
    ).toBe("invalid");
    expect((await call("backup_skip_set", { vmid: 0, disk: "scsi1", reason: "x" })).kind).toBe(
      "invalid",
    );
  });

  it("the inverse of each write, run as the registry says, restores the list", async () => {
    const { call } = setup();
    const before = await listOf(call);
    for (const [id, input] of [
      ["backup_skip_set", { vmid: 101, disk: "scsi1", reason: "changed", expectedVersion: null }],
      ["backup_skip_set", { vmid: 102, disk: "virtio0", reason: "card", expectedVersion: null }],
      ["backup_skip_remove", { vmid: 101, disk: "scsi1" }],
    ] as const) {
      const res = (await call(id, input)) as { kind: string; value: unknown };
      expect(res.kind).toBe("ok");
      const inv = operationRegistry.get(id)?.inverse;
      const next = inv?.input(input as never, res.value as never);
      expect((await call(inv?.operation as string, next)).kind).toBe("ok");
      expect(await listOf(call)).toEqual(before);
    }
  });

  it("previews read the entry and write nothing", async () => {
    const { call, services } = setup();
    const p = await operationRegistry
      .get("backup_skip_remove")
      ?.preview?.({ services, actor: operator }, { vmid: 101, disk: "scsi1" });
    expect(p?.records).toMatchObject([{ kind: "backup-skip", id: "101:scsi1", state: "listed" }]);
    expect((await listOf(call))[0]?.enabled).toBe(true);
  });
});
