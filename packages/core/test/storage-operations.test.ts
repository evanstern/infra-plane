// T011: list_storage, get_share, get_storage_forecast and propose_remount (spec 060, ADR-0022):
// tool-set gating, bodies, refusals, audit, and that a change operation proposes but never approves.
import type { DeclaredMount } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createStorageService } from "../src/app/storage/service.js";
import { isGateError } from "../src/domain/plan.js";
import {
  type AuditInput,
  DEFAULT_AGENT_TOOL_SET,
  invokeOperation,
  OPERATOR_ONLY_OPERATIONS,
  type OperationServices,
  operationRegistry,
  portFeatures,
  resolveToolSet,
} from "../src/index.js";
import { makeHarness } from "./support/harness.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubMountProbe, createStubStorage } from "./support/stub-storage.js";

const NOW = new Date("2026-12-11T12:00:00.000Z");
const HOST = "app-01.example.internal";
const GB = 1_000_000_000;
const mounts: DeclaredMount[] = [
  {
    host: HOST,
    vm: 9001,
    mountPoint: "/mnt/media",
    share: "nas-a/media",
    mode: "ro",
    probe: "ssh",
  },
];

const IDS = ["list_storage", "get_share", "get_storage_forecast", "propose_remount"];

const setup = async (opts: { canRemount?: boolean; withStorage?: boolean } = {}) => {
  const entries: AuditInput[] = [];
  const probe = createStubMountProbe("ssh", () => NOW);
  probe.canRemount = opts.canRemount ?? true;
  probe.states.set(`${HOST}|/mnt/media`, "stale");
  const nas = createStubStorage("nas-a", {
    volumes: [
      {
        id: "volume_1",
        name: "Volume 1",
        status: "normal",
        totalBytes: 800 * GB,
        usedBytes: 100 * GB,
        at: NOW,
      },
    ],
    shares: [
      {
        name: "media",
        volumeId: "volume_1",
        protocols: ["nfs"],
        usedBytes: 50 * GB,
        quotaBytes: 200 * GB,
        at: NOW,
      },
    ],
  });
  const storage = createStorageService({
    clock: () => NOW,
    store: createMiniStore(),
    instances: [nas],
    probes: [{ port: probe }],
    mounts,
  });
  await storage.refreshNow();
  const h = makeHarness({ storage });
  const services = {
    audit: {
      record: async (input: AuditInput) => {
        entries.push(input);
        return input as never;
      },
    },
    gate: h.gate,
    ...(opts.withStorage === false ? {} : { storage }),
  } as unknown as OperationServices;
  const call = (id: string, input: unknown, actor: unknown = { kind: "agent", keyId: "k1" }) =>
    invokeOperation(operationRegistry, id, input, {
      services,
      actor: actor as never,
      surface: "mcp",
    });
  return { call, entries, services, h, probe };
};

describe("storage operations: registration and gating", () => {
  it("are in the registry and the default agent set, and none is operator-only", () => {
    for (const id of IDS) {
      expect(operationRegistry.get(id)).toBeDefined();
      expect(DEFAULT_AGENT_TOOL_SET.operations).toContain(id);
      expect(OPERATOR_ONLY_OPERATIONS).not.toContain(id);
    }
    for (const id of IDS.slice(0, 3)) {
      const op = operationRegistry.get(id);
      expect(op?.effect).toBe("read");
      expect(op?.hints?.readOnly).toBe(true);
    }
    expect(operationRegistry.get("propose_remount")?.effect).toBe("change");
    expect(operationRegistry.get("propose_remount")?.hints?.readOnly).toBe(false);
  });

  it("are offered only when storage exists, and propose_remount only when a probe can remount", async () => {
    const hv = { capabilities: () => ({ taskLog: true }) } as never;
    const ids = (f: ReturnType<typeof portFeatures>) =>
      resolveToolSet(operationRegistry, DEFAULT_AGENT_TOOL_SET, f).map((o) => o.id);
    expect(ids(portFeatures({ hypervisor: hv }))).not.toContain("list_storage");
    const full = (await setup()).services.storage;
    const some = ids(portFeatures({ hypervisor: hv, storage: full as never }));
    for (const id of IDS) expect(some).toContain(id);
    const none = (await setup({ canRemount: false })).services.storage;
    const noRemount = ids(portFeatures({ hypervisor: hv, storage: none as never }));
    expect(noRemount).toContain("list_storage");
    expect(noRemount).not.toContain("propose_remount");
  });
});

describe("storage_rescan (spec 082)", () => {
  it("is a read operation in the default agent set, and not operator-only", () => {
    const op = operationRegistry.get("storage_rescan");
    expect(op?.effect).toBe("read");
    expect(op?.hints?.readOnly).toBe(true);
    expect(DEFAULT_AGENT_TOOL_SET.operations).toContain("storage_rescan");
    expect(OPERATOR_ONLY_OPERATIONS).not.toContain("storage_rescan");
  });

  it("re-scans one instance or all, audits who asked, and refuses an unknown instance", async () => {
    const { call, entries } = await setup();
    const r = await call("storage_rescan", { instance: "nas-a" });
    if (r.kind !== "ok") throw new Error(`expected ok, got ${r.kind}`);
    const out = r.value as { instances: { name: string; lastScanAt: string | null }[] };
    expect(out.instances).toMatchObject([{ name: "nas-a", lastScanAt: NOW.toISOString() }]);
    expect(entries.map((e) => [e.tool, e.outcome])).toEqual([
      ["storage_rescan", "allowed"],
      ["storage_rescan", "succeeded"],
    ]);
    expect(entries[0]?.target).toEqual({ instance: "nas-a" });
    const all = await call("storage_rescan", {});
    expect(all.kind).toBe("ok");
    const bad = await call("storage_rescan", { instance: "nas-z" });
    expect(bad.kind === "refused" && bad.code).toBe("storage.unknown_instance");
  });
});

describe("storage read operations", () => {
  it("list_storage serves instances, probes and shares, and filters by instance", async () => {
    const { call, entries } = await setup();
    const r = await call("list_storage", {});
    if (r.kind !== "ok") throw new Error(`expected ok, got ${r.kind}`);
    const out = r.value as {
      instances: { name: string; reachable: boolean }[];
      probes: { name: string }[];
      shares: { key: string; mounts: { state: string }[] }[];
    };
    expect(out.instances).toEqual([expect.objectContaining({ name: "nas-a", reachable: true })]);
    expect(out.probes).toEqual([expect.objectContaining({ name: "ssh" })]);
    expect(out.shares.map((s) => s.key)).toEqual(["share:nas-a/media"]);
    expect(out.shares[0]?.mounts[0]?.state).toBe("stale");
    expect(entries.map((e) => [e.tool, e.outcome])).toEqual([
      ["list_storage", "allowed"],
      ["list_storage", "succeeded"],
    ]);
    const none = await call("list_storage", { instance: "nas-z" });
    expect(none.kind).toBe("refused");
    if (none.kind === "refused") expect(none.code).toBe("storage.unknown_instance");
  });

  it("get_share serves one share by either key form, and refuses unknown or malformed ones", async () => {
    const { call } = await setup();
    for (const share of ["nas-a/media", "share:nas-a/media"]) {
      const r = await call("get_share", { share });
      if (r.kind !== "ok") throw new Error(`expected ok, got ${r.kind}`);
      expect((r.value as { share: { key: string } }).share.key).toBe("share:nas-a/media");
    }
    const unknown = await call("get_share", { share: "nas-a/nope" });
    expect(unknown.kind === "refused" && unknown.code).toBe("storage.unknown_share");
    const bad = await call("get_share", { share: "nas-a" });
    expect(bad.kind === "refused" && bad.code).toBe("storage.bad_share");
  });

  it("get_storage_forecast serves a forecast and refuses a bad subject", async () => {
    const { call } = await setup();
    const r = await call("get_storage_forecast", { subject: "share:nas-a/media" });
    if (r.kind !== "ok") throw new Error(`expected ok, got ${r.kind}`);
    expect(r.value).toMatchObject({ subject: "share:nas-a/media", method: "linear" });
    const bad = await call("get_storage_forecast", { subject: "banana" });
    expect(bad.kind === "refused" && bad.code).toBe("storage.bad_share");
  });

  it("refuse cleanly when called without the service", async () => {
    const { call } = await setup({ withStorage: false });
    expect((await call("list_storage", {})).kind).toBe("refused");
  });
});

describe("propose_remount", () => {
  it("plans a storage.remount, audited with the plan's own target, and never approves", async () => {
    const { call, entries, h, probe } = await setup();
    const r = await call("propose_remount", { host: HOST, mountPoint: "/mnt/media" });
    if (r.kind !== "ok") throw new Error(`expected ok, got ${JSON.stringify(r)}`);
    const plan = r.value as { id: string; status: string; action: string; target: unknown };
    expect(plan).toMatchObject({
      status: "pending",
      action: "storage.remount",
      target: { kind: "mount", host: HOST, mountPoint: "/mnt/media", share: "nas-a/media" },
    });
    expect((await h.gate.getPlan(plan.id)).status).toBe("pending");
    expect(probe.remounts).toEqual([]);
    const outcome = entries.find((e) => e.tool === "propose_remount" && e.outcome === "succeeded");
    expect(outcome?.target).toMatchObject({ kind: "mount", share: "nas-a/media" });
    // An agent cannot approve it or apply it.
    try {
      await h.gate.approve({ kind: "agent", keyId: "k1" } as never, "Agent", plan.id, 1);
      throw new Error("approve should refuse");
    } catch (e) {
      expect(isGateError(e) && e.code).toBe("not-operator");
    }
  });

  it("refuses a mount that is not declared and a probe that cannot remount", async () => {
    const a = await setup();
    const unknown = await a.call("propose_remount", { host: HOST, mountPoint: "/mnt/none" });
    expect(unknown.kind === "refused" && unknown.code).toBe("not-found");
    const b = await setup({ canRemount: false });
    const noCap = await b.call("propose_remount", { host: HOST, mountPoint: "/mnt/media" });
    expect(noCap.kind === "refused" && noCap.code).toBe("storage.no_remount");
  });

  it("plan_change accepts storage.remount with params and rejects a top-level host", async () => {
    const { call } = await setup();
    const ok = await call("plan_change", {
      action: "storage.remount",
      params: { host: HOST, mountPoint: "/mnt/media", share: "nas-a/media" },
    });
    expect(ok.kind).toBe("ok");
    const bad = await call("plan_change", { action: "storage.remount", host: HOST });
    expect(bad.kind).toBe("invalid");
    const noParams = await call("plan_change", { action: "storage.remount" });
    expect(noParams.kind).toBe("invalid");
  });
});
