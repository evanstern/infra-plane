// Spec 140 SC1: every plan action's family builds a brief. One plan of every PLAN_ACTIONS action
// is made against the fakes; each brief parses as a planBriefSchema with 3 to 6 facts and a title
// that does not hold the action id. The plan view serves the brief (SC3: an older plan has none).
import {
  type DeclaredMount,
  PLAN_ACTIONS,
  type PlanAction,
  planBriefSchema,
  provisioningProfileSchema,
} from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createDeployRunners } from "../src/app/deploy-runners.js";
import { createDiscoveryService } from "../src/app/discovery/service.js";
import { createExpiryService } from "../src/app/expiry/service.js";
import { createNetworkService } from "../src/app/network/service.js";
import { createProvisioningService } from "../src/app/provisioning/service.js";
import { createStorageService } from "../src/app/storage/service.js";
import { planJson } from "../src/app/surface-views.js";
import type { PlanRecord } from "../src/domain/plan.js";
import {
  createHousekeepingService,
  type HostHousekeepingPort,
  type PendingUpdate,
} from "../src/index.js";
import type { HypervisorBackup } from "../src/ports/hypervisor.js";
import type { ToolGatewayPort } from "../src/ports/tool-gateway.js";
import { makeHarness, opCaller } from "./support/harness.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubCertRenewal } from "./support/stub-cert-renewal.js";
import { createMemoryJournal, createStubDeployRunner } from "./support/stub-deploy.js";
import { createStubDesired, declared } from "./support/stub-desired.js";
import { sighting, stubDiscovery } from "./support/stub-discovery.js";
import { createStubDrill, stubDrillBackups } from "./support/stub-drill.js";
import { certItem, createStubExpiry, DAY } from "./support/stub-expiry.js";
import { createStubForge } from "./support/stub-forge.js";
import { stubForgeChange } from "./support/stub-forge-change.js";
import { createStubHostActions } from "./support/stub-host-actions.js";
import { createStubHostCommand } from "./support/stub-host-command.js";
import { createStubHosts, factsOf } from "./support/stub-hosts.js";
import { createStubHypervisor } from "./support/stub-hypervisor.js";
import { stubIac } from "./support/stub-iac.js";
import { stubDns, stubProxy } from "./support/stub-network.js";
import { createStubRuntime, workload } from "./support/stub-runtime.js";
import { createStubMountProbe } from "./support/stub-storage.js";

const START = new Date("2026-01-01T00:00:00.000Z");
const HOST = "docker-example-01";
const MP = "/mnt/media";
const SHARE = "nas-a/media";
const MOUNTS: DeclaredMount[] = [
  { host: HOST, vm: 9001, mountPoint: MP, share: SHARE, mode: "ro", probe: "ssh" },
];
const CERT_ITEM = "tls-a:certificate:www.example.internal:443";
const GIB = 1024 ** 3;

const rig = async (action?: string) => {
  // Network
  const net = createNetworkService({
    store: createMiniStore(),
    clock: () => START,
    proxies: [{ port: stubProxy("edge", {}), service: "traefik" }],
    dns: [{ port: stubDns("lan"), service: "pihole" }],
    declarations: async () => ({
      text: [
        "routes:",
        '  - { name: shop, proxy: edge, hosts: [shop.example.internal], target: "http://192.0.2.21:3000" }',
        "records:",
        "  - { name: shop.example.internal, dns: lan, type: A, value: 192.0.2.30 }",
      ].join("\n"),
      file: "network.yml",
      revision: "r1",
    }),
    resolver: { placementHost: async () => HOST, addressOf: () => "192.0.2.20" },
  });
  // IaC
  const iac = stubIac(["main"]);
  iac.history = ["rev-1", "rev-2"];
  iac.pending = [{ addr: "stub_vm.web-a", action: "create" }];
  const forge = stubForgeChange();
  forge.files.set("example/iac@main:t.tmpl", 'resource "stub_vm" "{{name}}" {}\n');
  const provisioning = createProvisioningService({
    store: createMiniStore(),
    clock: () => START,
    profiles: [
      provisioningProfileSchema.parse({
        id: "demo",
        label: "Demo",
        workspace: "main",
        repo: "example/iac",
        path: "vms/{name}.tf",
        template: "t.tmpl",
        fields: [{ name: "name", type: "string" }],
      }),
    ],
    iac: [iac],
    forge: { port: forge, repos: ["example/iac"] },
    history: createStubForge({}),
    hypervisor: createStubHypervisor(),
  });
  // Runtimes, stacks
  const runner = createStubDeployRunner();
  const desired = createStubDesired("repo", [declared("repo", HOST, "shop", [["web", "x"]])]);
  desired.revisions[`${HOST}/shop`] = [
    {
      revision: "rev1",
      files: [
        {
          path: "shop/compose.yaml",
          content: "services:\n  web:\n    image: registry.example.internal/shop/web:1\n",
        },
      ],
    },
    {
      revision: "rev2",
      files: [
        {
          path: "shop/compose.yaml",
          content: "services:\n  web:\n    image: registry.example.internal/shop/web:2\n",
        },
      ],
    },
  ];
  desired.history = true;
  const journal = createMemoryJournal();
  journal.records.push({
    id: "d0",
    host: HOST,
    stack: "shop",
    revision: "rev1",
    previousRevision: null,
    runnerId: "stub-runner",
    kind: "deploy",
    outcome: "succeeded",
    planId: "p0",
    actor: "Op",
    startedAt: "2025-12-31T00:00:00.000Z",
    finishedAt: "2025-12-31T00:01:00.000Z",
    eventCount: 0,
    lastEvents: [],
  });
  if (action === "stack.rollback") {
    journal.records.push({
      ...(journal.records[0] as (typeof journal.records)[number]),
      id: "d1",
      revision: "rev2",
      previousRevision: "rev1",
      startedAt: "2026-01-01T00:00:00.000Z",
      finishedAt: "2026-01-01T00:01:00.000Z",
    });
  }
  const rt = createStubRuntime(HOST, [
    workload(HOST, "c1", {
      name: "web-1",
      stack: "shop",
      image: { ref: "registry.example.internal/shop/web:1", digest: null },
    }),
  ]);
  // Host patch
  const hosts = createStubHosts(["vm:101"], () => new Date(0));
  hosts.script.set(
    "vm:101",
    factsOf("vm:101", new Date(0), {
      updates: {
        pending: 1,
        security: 1,
        items: [{ name: "openssl", version: "3.0.2-2", security: true }],
        truncated: false,
      },
    }),
  );
  // Housekeeping
  const upd: PendingUpdate = {
    name: "a",
    currentVersion: "1",
    newVersion: "2",
    security: false,
  };
  const hk: HostHousekeepingPort = {
    instance: "pve",
    kind: "test",
    capabilities: () => ({ updates: true, disks: false, firewall: false, refreshUpdates: true }),
    listNodes: async () => ["node-a"],
    pendingUpdates: async () => ({ packages: [upd], at: START }),
    disks: async () => [],
    firewall: async () => ({ cluster: null, node: null, at: START }),
    refreshUpdates: async () => "task-1",
    taskStatus: async () => ({ status: "ok", exitMessage: null }),
  };
  const housekeeping = createHousekeepingService({ clock: () => START, instances: [hk] });
  await housekeeping.refreshNow();
  // Storage
  const probe = createStubMountProbe("ssh", () => START);
  probe.states.set(`${HOST}|${MP}`, "stale");
  const storage = createStorageService({
    clock: () => START,
    store: createMiniStore(),
    instances: [],
    probes: [{ port: probe }],
    mounts: MOUNTS,
  });
  // Cert
  const certSource = createStubExpiry("tls-a", [
    certItem("tls-a", "www.example.internal", new Date(START.getTime() + 3 * DAY), "vm:101"),
  ]);
  const certPort = createStubCertRenewal(
    certSource,
    { id: "www", item: CERT_ITEM },
    new Date(START.getTime() + 90 * DAY),
  );
  const expiryHolder: { svc?: ReturnType<typeof createExpiryService> } = {};
  // Discovery
  const scanner = stubDiscovery({ instance: "scanner", scan: true });
  scanner.seen = [
    sighting({
      at: START,
      mac: "02:00:00:00:00:0a",
      ip: "192.0.2.10",
      hostname: "printer-example",
    }),
  ];
  const discovery = createDiscoveryService({
    store: createMiniStore(),
    clock: () => START,
    instances: [scanner],
    subnets: [{ cidr: "192.0.2.0/24", probes: ["ping", "tcp-top"], instance: "scanner" }],
    catalog: () => ({
      writable: () => true,
      get: async () => null,
      put: async () => ({}) as never,
    }),
  });
  await discovery.observeNow();
  // Ext: only the catalog is read at plan time.
  const gateway = {
    extCatalog: async () => ({
      entries: [{ server: "demo", tool: "restart_thing", state: "offered", effect: "change" }],
    }),
    callExt: async () => ({ ok: true }),
  } as unknown as ToolGatewayPort;
  // Drill
  const drill = createStubDrill();
  const holder: { h?: ReturnType<typeof makeHarness> } = {};
  const h = makeHarness({
    diskCeilingGiB: 200,
    network: { network: net },
    iac: { provisioning },
    runtimes: new Map([[HOST, { port: rt, vmid: 9001 }]]),
    stack: {
      runners: createDeployRunners([{ runner, stacks: [`${HOST}/*`] }]),
      desired: [desired],
      journal,
    },
    hostPatch: { actions: createStubHostActions(["vm:101"]), facts: hosts },
    hostCommand: { port: createStubHostCommand() },
    housekeeping: { housekeeping, pollMs: 1 },
    storage,
    cert: {
      port: certPort,
      expiry: {
        report: () => (expiryHolder.svc as NonNullable<typeof expiryHolder.svc>).report(),
        recheck: (id, d) =>
          (expiryHolder.svc as NonNullable<typeof expiryHolder.svc>).recheck(id, d),
      },
    },
    discovery: { discovery },
    ext: { gateway: () => gateway },
    drill: {
      port: drill,
      checksFor: () => ({ checks: [{ kind: "boot" }, { kind: "agent" }], bootTimeoutSec: 120 }),
      backups: {
        state: () => stubDrillBackups(holder.h?.store as never, () => START).state(),
        recordDrillProof: (planId, key, input) =>
          stubDrillBackups(holder.h?.store as never, () => START).recordDrillProof(
            planId,
            key,
            input,
          ),
      },
    },
  });
  holder.h = h;
  const expiry = createExpiryService({ store: h.store, clock: h.now, sources: [certSource] });
  expiryHolder.svc = expiry;
  await expiry.collect(new Date(START.getTime() + 60_000));
  h.hv.caps = {
    ...h.hv.caps,
    backups: { list: true, create: true },
    resources: true,
    resizeDisk: true,
  };
  h.hv.resources.set(101, {
    ref: { node: "node-a", vmid: 101 },
    cores: 2,
    sockets: 1,
    memoryMiB: 4096,
    balloonMiB: null,
    disks: [{ id: "scsi0", sizeGiB: 40, storage: "local", bus: "scsi" }],
    devices: [],
    readAt: new Date(0),
  });
  h.hv.addSnapshot(101, "snap1");
  const backup: HypervisorBackup = {
    id: "store1:vzdump-101-new",
    vmid: 101,
    node: "node-a",
    storage: "store1",
    at: new Date("2025-12-31T02:00:00Z"),
    outcome: "ok",
    sizeBytes: 2 * GIB,
    verification: null,
  };
  h.hv.backupList = [backup];
  return h;
};

const REQUESTS: Record<
  PlanAction,
  {
    vmid?: number;
    host?: string;
    stack?: string;
    workloadId?: string;
    params?: Record<string, unknown>;
  }
> = {
  "vm.start": { vmid: 101 },
  "vm.shutdown": { vmid: 101, params: { timeoutSec: 30 } },
  "vm.reboot": { vmid: 101 },
  "snapshot.create": { vmid: 101, params: { name: "before-change" } },
  "snapshot.rollback": { vmid: 101, params: { name: "snap1" } },
  "snapshot.delete": { vmid: 101, params: { names: ["snap1"] } },
  "vm.backup": { vmid: 101, params: { storage: "store1" } },
  "workload.restart": { host: HOST, workloadId: "c1" },
  "workload.stop": { host: HOST, workloadId: "c1" },
  "drill.run": { vmid: 101 },
  "drill.cleanup": { params: { targetId: "9900" } },
  "vm.disk.grow": { vmid: 101, params: { disk: "scsi0", newSizeGiB: 60 } },
  "stack.deploy": { host: HOST, stack: "shop" },
  "stack.rollback": { host: HOST, stack: "shop", params: { revision: "rev1" } },
  "storage.remount": { params: { host: HOST, mountPoint: MP, share: SHARE } },
  "host.patch": { vmid: 101, params: { scope: "security" } },
  "route.sync": { params: { proxy: "edge" } },
  "dns.sync": { params: { dns: "lan" } },
  "iac.apply": { params: { workspace: "main", revision: "rev-2" } },
  "ext.call": { params: { server: "demo", tool: "restart_thing", arguments: {} } },
  "host.command": {
    host: "vm:101",
    params: { command: "uptime", timeoutSec: 30, runId: "urn:run:1", stepIndex: 2 },
  },
  "node.updates.refresh": { params: { node: "node-a" } },
  "cert.renew": { params: { item: CERT_ITEM } },
  "network.scan": { params: { subnet: "192.0.2.0/24", probes: ["ping"] } },
  "device.adopt": {
    params: { key: "02-00-00-00-00-0a", name: "printer-example", purpose: "Office printer" },
  },
  "device.ignore": { params: { key: "02-00-00-00-00-0a" } },
};

describe("every plan action has a brief (spec 140 SC1)", () => {
  it("covers every action in PLAN_ACTIONS", () => {
    expect(Object.keys(REQUESTS).sort()).toEqual([...PLAN_ACTIONS].sort());
  });

  it.each([...PLAN_ACTIONS])(
    "%s: 3 to 6 facts and a title without the action id",
    async (action) => {
      const h = await rig(action);
      // drill.cleanup needs a leftover target in the pool.
      if (action === "drill.cleanup") {
        const drillPort = createStubDrill();
        drillPort.live.set("9900", { id: "9900", label: "drill-9900" });
        const h2 = makeHarness({
          drill: {
            port: drillPort,
            checksFor: () => ({ checks: [], bootTimeoutSec: 60 }),
            backups: {
              state: () => stubDrillBackups(h.store, h.now).state(),
              recordDrillProof: (p, k, i) =>
                stubDrillBackups(h.store, h.now).recordDrillProof(p, k, i),
            },
          },
        });
        const plan = await h2.gate.planChange(opCaller, { action, ...REQUESTS[action] });
        expectBrief(plan, action);
        return;
      }
      const plan = await h.gate.planChange(opCaller, { action, ...REQUESTS[action] });
      expectBrief(plan, action);
    },
  );
});

const expectBrief = (plan: PlanRecord, action: string): void => {
  const parsed = planBriefSchema.safeParse(plan.brief);
  expect(parsed.success, `${action}: ${JSON.stringify(plan.brief)}`).toBe(true);
  const brief = parsed.success ? parsed.data : null;
  expect(brief?.title).not.toContain(action);
  expect(brief?.sentence).not.toContain(action);
  // The plan view serves it.
  expect(planJson(plan).brief).toEqual(plan.brief);
};

describe("a plan stored before the brief (SC3)", () => {
  it("serves without a brief", async () => {
    const h = await rig();
    const plan = await h.gate.planChange(opCaller, { action: "vm.start", vmid: 101 });
    const { brief: _brief, ...older } = plan;
    const view = planJson(older as PlanRecord);
    expect(view.brief).toBeUndefined();
    expect(view.id).toBe(plan.id);
  });
});
