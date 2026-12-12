// Spec 032, T007: the estate tree's data (D7). The top flag of a row is the most urgent state
// among its own and its children's: solid rung before mid before pale; within a rung, danger
// before action before the rest; backup flags in the server's severity order.
import type {
  BackupFlag,
  CatalogEntryView,
  CoverageRow,
  RuntimeHostState,
  SubjectStateView,
} from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import type { Inventory } from "../app/lib/api";
import { buildEstateTree, type TreeFlag, topFlag } from "../app/lib/tree";

const nodeFlag = (state: string): TreeFlag => ({ family: "Node", state });
const vmFlag = (state: string): TreeFlag => ({ family: "VM", state });
const backupFlag = (state: BackupFlag): TreeFlag => ({ family: "Backup flag", state });

function vm(vmid: number, node: string, status: string): Inventory["vms"][number] {
  return {
    node,
    vmid,
    name: `vm-example-0${vmid}`,
    status: status as Inventory["vms"][number]["status"],
    lock: null,
    cpu: { used: 0, count: 1 },
    memory: { used: 0, max: 1 },
    disk: { used: null, max: 1 },
    uptimeSec: 0,
    observedAt: "2026-12-11T00:00:00Z",
  };
}

function inventory(nodes: [string, string][], vms: Inventory["vms"], stale = false): Inventory {
  return {
    nodes: nodes.map(([name, status]) => ({
      id: name,
      name,
      status: status as Inventory["nodes"][number]["status"],
    })),
    vms,
    confirmedAt: null,
    stale,
  };
}

function subject(vmid: number, flags: BackupFlag[]): SubjectStateView {
  return {
    subject: {
      key: `vm:${vmid}`,
      kind: "vm",
      name: `vm-example-0${vmid}`,
      intervalHours: 24,
      graceRatio: 1.5,
      notBackedUp: null,
      origin: "inventory",
    },
    newest: null,
    recent: [],
    sizeTrend: [],
    proof: { newestPassed: null, newest: null, ageDays: null },
    flags,
    stale: false,
  };
}

describe("topFlag", () => {
  it("is null with nothing", () => {
    expect(topFlag([])).toBeNull();
  });

  it("puts a solid rung before a pale one", () => {
    // no backup is action solid; a node offline is danger pale.
    expect(topFlag([nodeFlag("offline"), backupFlag("no-backup")])).toEqual(
      backupFlag("no-backup"),
    );
  });

  it("puts mid before pale", () => {
    expect(topFlag([backupFlag("unproven"), backupFlag("overdue")])).toEqual(backupFlag("overdue"));
  });

  it("puts danger before action before the rest within one rung", () => {
    // node offline (danger, pale) before VM unknown (unknown, pale)
    expect(topFlag([vmFlag("unknown"), nodeFlag("offline")])).toEqual(nodeFlag("offline"));
    // overdue (info, mid) and size drop (info, mid): the server's severity order breaks the tie.
    expect(topFlag([backupFlag("size-drop"), backupFlag("overdue")])).toEqual(
      backupFlag("overdue"),
    );
  });

  it("follows the server's severity order among solid backup flags", () => {
    expect(topFlag([backupFlag("verification-failed"), backupFlag("restore-failed")])).toEqual(
      backupFlag("restore-failed"),
    );
    expect(topFlag([backupFlag("restore-failed"), backupFlag("no-backup")])).toEqual(
      backupFlag("no-backup"),
    );
  });

  it("ignores states that are not flags", () => {
    expect(topFlag([nodeFlag("online"), vmFlag("running"), vmFlag("stopped")])).toBeNull();
  });
});

describe("buildEstateTree", () => {
  const inv = inventory(
    [
      ["node-example-01", "online"],
      ["node-example-02", "offline"],
    ],
    [
      vm(101, "node-example-01", "running"),
      vm(102, "node-example-01", "stopped"),
      vm(201, "node-example-02", "running"),
    ],
  );

  it("builds realm, nodes and VMs with their addresses", () => {
    const tree = buildEstateTree(inv, []);
    expect(tree).toMatchObject({ kind: "realm", name: "Estate", to: "/estate" });
    expect(tree.children.map((n) => [n.kind, n.name, n.to])).toEqual([
      ["node", "node-example-01", "/estate/nodes/node-example-01"],
      ["node", "node-example-02", "/estate/nodes/node-example-02"],
    ]);
    const first = tree.children[0];
    expect(first?.children.map((v) => [v.kind, v.name, v.to])).toEqual([
      ["vm", "vm-example-0101", "/estate/vms/101"],
      ["vm", "vm-example-0102", "/estate/vms/102"],
    ]);
  });

  it("gives every row a distinct id", () => {
    const ids: string[] = [];
    const walk = (n: ReturnType<typeof buildEstateTree>) => {
      ids.push(n.id);
      for (const c of n.children) walk(c);
    };
    walk(buildEstateTree(inv, []));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("flags an offline node and carries it up to the realm", () => {
    const tree = buildEstateTree(inv, []);
    expect(tree.children[0]?.flag).toBeNull();
    expect(tree.children[1]?.flag).toEqual(nodeFlag("offline"));
    expect(tree.flag).toEqual(nodeFlag("offline"));
  });

  it("flags a VM with unknown status and a VM with a backup flag, and lifts the worst to its node", () => {
    const withUnknown = inventory(
      [["node-example-01", "online"]],
      [vm(101, "node-example-01", "unknown"), vm(102, "node-example-01", "running")],
    );
    const tree = buildEstateTree(withUnknown, [subject(102, ["no-backup", "unproven"])]);
    const node = tree.children[0];
    expect(node?.children[0]?.flag).toEqual(vmFlag("unknown"));
    expect(node?.children[1]?.flag).toEqual(backupFlag("no-backup"));
    // no backup (action solid) outranks VM unknown (pale)
    expect(node?.flag).toEqual(backupFlag("no-backup"));
    expect(tree.flag).toEqual(backupFlag("no-backup"));
  });

  it("leaves a row with no flag without a pill", () => {
    const clean = inventory(
      [["node-example-01", "online"]],
      [vm(101, "node-example-01", "running")],
    );
    const tree = buildEstateTree(clean, [subject(101, [])]);
    expect(tree.flag).toBeNull();
    expect(tree.children[0]?.children[0]?.flag).toBeNull();
  });

  it("ignores backup subjects that are not VMs in the inventory", () => {
    const clean = inventory(
      [["node-example-01", "online"]],
      [vm(101, "node-example-01", "running")],
    );
    const service: SubjectStateView = {
      ...subject(101, ["no-backup"]),
      subject: { ...subject(101, []).subject, key: "service:wiki", kind: "service", name: "wiki" },
    };
    expect(buildEstateTree(clean, [service]).flag).toBeNull();
  });

  it("uses the realm name when one is given", () => {
    expect(buildEstateTree(inv, [], "example-realm").name).toBe("example-realm");
  });

  it("builds an empty realm for an empty inventory", () => {
    const tree = buildEstateTree(inventory([], []), []);
    expect(tree.children).toEqual([]);
    expect(tree.flag).toBeNull();
  });
});

// Spec 044, T018: stacks under their VM, hosts with no VM in a "Hosts" group, each with its top flag.
describe("buildEstateTree: stacks", () => {
  const inv = inventory(
    [["node-example-01", "online"]],
    [vm(101, "node-example-01", "running"), vm(102, "node-example-01", "running")],
  );
  const host = (
    name: string,
    vmid: number | null,
    stacks: { name: string; notRunning?: number; unhealthy?: number }[],
    reachable = true,
  ): RuntimeHostState => ({
    name,
    kind: "fake",
    vmid,
    capabilities: {
      stacks: true,
      volumes: true,
      networks: true,
      health: true,
      logs: true,
      logsFollow: true,
      restart: true,
      stop: true,
    },
    reachable,
    readAt: "2026-12-11T10:00:00Z",
    error: null,
    stacks: stacks.map((s) => ({
      name: s.name,
      workloads: 2,
      running: 2 - (s.notRunning ?? 0),
      notRunning: s.notRunning ?? 0,
      unhealthy: s.unhealthy ?? 0,
    })),
  });

  it("puts a host's stacks under the VM it runs on, with the stack address", () => {
    const tree = buildEstateTree(inv, [], "Estate", [
      host("docker-example-01", 101, [{ name: "demo-shop" }, { name: "demo-wiki" }]),
    ]);
    const vmRow = tree.children[0]?.children[0];
    expect(vmRow?.children.map((s) => [s.kind, s.name, s.to, s.flag])).toEqual([
      ["stack", "demo-shop", "/estate/stacks/docker-example-01%2Fdemo-shop", null],
      ["stack", "demo-wiki", "/estate/stacks/docker-example-01%2Fdemo-wiki", null],
    ]);
    expect(tree.children[0]?.children[1]?.children).toEqual([]);
  });

  it("flags a stopped stack, and the flag rises to the VM, node and realm", () => {
    const tree = buildEstateTree(inv, [], "Estate", [
      host("docker-example-01", 101, [{ name: "demo-shop", notRunning: 1 }]),
    ]);
    const stopped = { family: "VM", state: "stopped" };
    const vmRow = tree.children[0]?.children[0];
    expect(vmRow?.children[0]?.flag).toMatchObject(stopped);
    expect(vmRow?.flag).toMatchObject(stopped);
    expect(tree.children[0]?.flag).toMatchObject(stopped);
    expect(tree.flag).toMatchObject(stopped);
  });

  it("flags an unhealthy stack, which outranks a stopped one", () => {
    const tree = buildEstateTree(inv, [], "Estate", [
      host("docker-example-01", 101, [
        { name: "a-stopped", notRunning: 1 },
        { name: "b-sick", unhealthy: 1 },
      ]),
    ]);
    const vmRow = tree.children[0]?.children[0];
    expect(vmRow?.children[1]?.flag).toMatchObject({ detail: "unhealthy" });
    expect(vmRow?.flag).toMatchObject({ detail: "unhealthy" });
  });

  it("puts hosts with no VM in the inventory under a Hosts group of the realm", () => {
    const tree = buildEstateTree(inv, [], "Estate", [
      host("docker-example-02", null, [{ name: "demo-api", notRunning: 1 }]),
      host("docker-example-03", 999, [{ name: "demo-db" }]),
    ]);
    const group = tree.children.at(-1);
    expect(group).toMatchObject({ kind: "group", name: "Hosts" });
    expect(group?.children.map((s) => [s.kind, s.name])).toEqual([
      ["stack", "docker-example-02/demo-api"],
      ["stack", "docker-example-03/demo-db"],
    ]);
    expect(group?.flag).toMatchObject({ state: "stopped" });
    expect(tree.flag).toMatchObject({ state: "stopped" });
  });

  it("omits the Hosts group when every host has a VM, and keeps ids distinct", () => {
    const tree = buildEstateTree(inv, [], "Estate", [
      host("docker-example-01", 101, [{ name: "s" }]),
    ]);
    expect(tree.children.map((c) => c.kind)).toEqual(["node"]);
    const ids: string[] = [];
    const walk = (n: ReturnType<typeof buildEstateTree>) => {
      ids.push(n.id);
      for (const c of n.children) walk(c);
    };
    walk(tree);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("flags every stack of an unreachable host as unknown", () => {
    const tree = buildEstateTree(inv, [], "Estate", [
      host("docker-example-01", 101, [{ name: "demo-shop" }], false),
    ]);
    expect(tree.children[0]?.children[0]?.children[0]?.flag).toMatchObject({
      family: "VM",
      state: "unknown",
    });
  });
});

describe("buildEstateTree: services (spec 046)", () => {
  const inv = inventory([["node-example-01", "online"]], [vm(1, "node-example-01", "running")]);
  const host = (name: string, vmid: number | null, stacks: string[]): RuntimeHostState => ({
    name,
    kind: "fake",
    vmid,
    capabilities: {
      stacks: true,
      volumes: true,
      networks: true,
      health: true,
      logs: true,
      logsFollow: true,
      restart: true,
      stop: true,
    },
    reachable: true,
    readAt: "2026-12-11T10:00:00Z",
    error: null,
    stacks: stacks.map((n) => ({ name: n, workloads: 1, running: 1, notRunning: 0, unhealthy: 0 })),
  });
  const entry = (name: string, placement: CatalogEntryView["placement"]): CatalogEntryView => ({
    name,
    displayName: null,
    purpose: "",
    placement,
    docs: [],
    backup: null,
    notes: "",
    dependsOn: [],
    version: 1,
    updatedAt: "2026-12-11T10:00:00.000Z",
    updatedBy: null,
    sourceId: null,
  });
  const row = (service: string, cells: CoverageRow["cells"]): CoverageRow => ({
    service,
    displayName: null,
    entity: `service:${service}`,
    cells,
    gaps: cells.length,
  });
  const gapCell = (
    over: Partial<CoverageRow["cells"][number]> = {},
  ): CoverageRow["cells"][number] => ({
    column: "image-pinned",
    family: "coverage",
    state: "gap",
    label: "Unpinned",
    href: "/x",
    reason: null,
    ...over,
  });
  const hosts = [host("docker-example-01", 1, ["demo-shop"])];

  it("shows a service under its stack, and its flag rises to the stack, VM, node and realm", () => {
    const tree = buildEstateTree(inv, [], "Estate", hosts, {
      entries: [entry("shop", { stack: "docker-example-01/demo-shop" })],
      rows: [row("shop", [gapCell()])],
    });
    const stack = tree.children[0]?.children[0]?.children[0];
    expect(stack?.kind).toBe("stack");
    expect(stack?.children.map((s) => [s.kind, s.name, s.to])).toEqual([
      ["service", "shop", "/estate/services/shop"],
    ]);
    const gap = { family: "Coverage", state: "gap" };
    expect(stack?.children[0]?.flag).toMatchObject(gap);
    expect(stack?.flag).toMatchObject(gap);
    expect(tree.children[0]?.children[0]?.flag).toMatchObject(gap);
    expect(tree.flag).toMatchObject(gap);
  });

  it("flags the worst of a service's cells: a backup flag outranks a coverage gap", () => {
    const tree = buildEstateTree(inv, [], "Estate", hosts, {
      entries: [entry("shop", { stack: "docker-example-01/demo-shop" })],
      rows: [
        row("shop", [
          gapCell(),
          gapCell({ column: "backed-up", family: "backup-flag", state: "no-backup" }),
          gapCell({ column: "monitored", family: "check", state: "up" }),
        ]),
      ],
    });
    const svc = tree.children[0]?.children[0]?.children[0]?.children[0];
    expect(svc?.flag).toMatchObject({ family: "Backup flag", state: "no-backup" });
  });

  it("has no flag for a service whose cells are all fine", () => {
    const tree = buildEstateTree(inv, [], "Estate", hosts, {
      entries: [entry("shop", { stack: "docker-example-01/demo-shop" })],
      rows: [row("shop", [gapCell({ state: "covered" })])],
    });
    expect(tree.children[0]?.children[0]?.children[0]?.children[0]?.flag).toBeNull();
    expect(tree.flag).toBeNull();
  });

  it("puts a VM-placed and a host-placed service under the VM, in catalog order after its stacks", () => {
    const tree = buildEstateTree(inv, [], "Estate", hosts, {
      entries: [
        entry("a", { vmid: 1 }),
        entry("b", { host: "docker-example-01" }),
        entry("c", { stack: "docker-example-01/demo-shop" }),
      ],
      rows: [],
    });
    const vmRow = tree.children[0]?.children[0];
    expect(vmRow?.children.map((n) => [n.kind, n.name])).toEqual([
      ["stack", "demo-shop"],
      ["service", "a"],
      ["service", "b"],
    ]);
    expect(vmRow?.children[0]?.children.map((n) => n.name)).toEqual(["c"]);
  });

  it("collects services with no place the tree knows under a Services group", () => {
    const tree = buildEstateTree(inv, [], "Estate", hosts, {
      entries: [
        entry("loose", null),
        entry("lost", { stack: "docker-example-09/none" }),
        entry("gone", { vmid: 99 }),
      ],
      rows: [row("loose", [gapCell()])],
    });
    const group = tree.children.at(-1);
    expect(group).toMatchObject({ kind: "group", name: "Services" });
    expect(group?.children.map((n) => n.name)).toEqual(["loose", "lost", "gone"]);
    expect(group?.flag).toMatchObject({ family: "Coverage", state: "gap" });
  });

  it("uses the display name and keeps ids distinct", () => {
    const tree = buildEstateTree(inv, [], "Estate", hosts, {
      entries: [{ ...entry("shop", { vmid: 1 }), displayName: "The shop" }],
      rows: [],
    });
    expect(tree.children[0]?.children[0]?.children[1]).toMatchObject({
      id: "service:shop",
      name: "The shop",
    });
  });
});
