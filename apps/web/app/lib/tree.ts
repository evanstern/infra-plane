// The estate tree's data (spec 032 D7, SPEC 5.5): realm, nodes and VMs, each row carrying its top
// flag. Pure: no React, no fetching. The tree component renders what this returns.
import {
  BACKUP_FLAGS,
  type CatalogEntryView,
  type CoverageRow,
  type DeviceView,
  type EngineSummary,
  type RuntimeHostState,
  type ShareView,
  type StorageInstanceView,
  type SubjectStateView,
} from "@infra-plane/contracts";
import { findState, type Rung } from "@infra-plane/ui/lib/states";
import type { Inventory } from "~/lib/api";
import { DEVICES_ADDRESS, deviceAddress, deviceLabel } from "~/lib/discovery";
import { type PillSpec, stackAddress, stackFlagPill } from "~/lib/runtime";
import { isGapCell, serviceAddress } from "~/lib/services";
import { instanceAddress, SHARES_ADDRESS, shareAddress } from "~/lib/storage";

export type TreeKind =
  | "realm"
  | "group"
  | "node"
  | "vm"
  | "stack"
  | "service"
  | "share"
  | "engine"
  | "device";

/** A state worth a pill on a tree row: a family and a state of the state table. */
export interface TreeFlag {
  family:
    | "Node"
    | "VM"
    | "Backup flag"
    | "Verification"
    | "Step"
    | "Check"
    | "Drift"
    | "Coverage"
    | "Capacity"
    | "Engine"
    | "Device";
  state: string;
  /** The runtime's own word, shown after the table's label (a stack's "unhealthy"). */
  detail?: string;
  /** Set where the builder already decided this is a flag (a stack's), so the state filter below is skipped. */
  declared?: true;
}

export interface TreeNode {
  id: string;
  kind: TreeKind;
  name: string;
  to: string;
  /** The most urgent flag among this row's own and its children's, or null. */
  flag: TreeFlag | null;
  children: TreeNode[];
  /** An engine row labelled personal: the row shows a small "personal" mark (spec 082 D9). */
  personal?: true;
}

const RUNG_RANK: Record<Rung, number> = { solid: 0, mid: 1, pale: 2 };

// The states that count as flags from what is built: a node that is not online, a VM whose state
// is unknown. Everything else (running, stopped, paused, online) is a plain state, not a flag.
const NODE_FLAG_STATES = new Set(["offline", "unknown"]);
const VM_FLAG_STATES = new Set(["unknown"]);
// Capacity is a flag only when storage is filling or full; ok and unknown are plain states.
const CAPACITY_FLAG_STATES = new Set(["filling", "full"]);
// An engine is a flag when it is slow or unreachable; reachable and not searched yet are plain states.
const ENGINE_FLAG_STATES = new Set(["slow", "unreachable"]);

function urgency(flag: TreeFlag): [number, number, number] | null {
  const entry = findState(flag.family, flag.state);
  if (!entry) return null;
  const hue = entry.hue === "danger" ? 0 : entry.hue === "action" ? 1 : 2;
  const severity =
    flag.family === "Backup flag"
      ? BACKUP_FLAGS.indexOf(flag.state as (typeof BACKUP_FLAGS)[number])
      : 0;
  return [RUNG_RANK[entry.rung], hue, severity];
}

/**
 * The hue that makes a tab's flag need attention (spec 156): its state resolves, through the state
 * table, to danger or action. Null for any other flag, or a state the table does not know.
 */
export function attentionHue(flag: TreeFlag | undefined | null): "danger" | "action" | null {
  if (!flag) return null;
  const hue = findState(flag.family, flag.state)?.hue;
  return hue === "danger" || hue === "action" ? hue : null;
}

/** Whether a tab's flag needs attention: a dot, not a pill, is drawn for it. */
export function needsAttention(flag: TreeFlag | undefined | null): boolean {
  return attentionHue(flag) !== null;
}

/**
 * The most urgent of `flags` (D7): solid rung before mid before pale; within a rung, danger before
 * action before the rest; then the server's severity order for backup flags; then input order.
 * Null for none. A state the table does not know, or that is not a flag state, never wins.
 */
export function topFlag(flags: readonly TreeFlag[]): TreeFlag | null {
  let best: TreeFlag | null = null;
  let bestRank: [number, number, number] | null = null;
  for (const flag of flags) {
    if (!flag.declared && flag.family === "Node" && !NODE_FLAG_STATES.has(flag.state)) continue;
    if (!flag.declared && flag.family === "VM" && !VM_FLAG_STATES.has(flag.state)) continue;
    if (!flag.declared && flag.family === "Capacity" && !CAPACITY_FLAG_STATES.has(flag.state))
      continue;
    if (!flag.declared && flag.family === "Engine" && !ENGINE_FLAG_STATES.has(flag.state)) continue;
    const rank = urgency(flag);
    if (!rank) continue;
    const better =
      bestRank === null ||
      rank[0] < bestRank[0] ||
      (rank[0] === bestRank[0] &&
        (rank[1] < bestRank[1] || (rank[1] === bestRank[1] && rank[2] < bestRank[2])));
    if (better) {
      best = flag;
      bestRank = rank;
    }
  }
  return best;
}

export const estatePath = "/estate";
export const nodeAddress = (name: string): string => `/estate/nodes/${encodeURIComponent(name)}`;
export const vmAddress = (vmid: number | string): string => `/estate/vms/${vmid}`;

const asFlag = (pill: PillSpec): TreeFlag => ({
  family: pill.family,
  state: pill.state,
  ...(pill.detail ? { detail: pill.detail } : {}),
  declared: true,
});

/** The catalog entries and the matrix rows the tree draws services from (spec 046). */
export interface ServiceTreeInput {
  entries: readonly CatalogEntryView[];
  rows: readonly CoverageRow[];
}

/** A service row's flag: the most urgent of its gap cells, in the cell's own family. */
function serviceFlag(row: CoverageRow | undefined): TreeFlag | null {
  if (!row) return null;
  const flags: TreeFlag[] = [];
  for (const cell of row.cells) {
    if (!isGapCell(cell)) continue;
    if (cell.family === "backup-flag") flags.push({ family: "Backup flag", state: cell.state });
    else if (cell.family === "check") flags.push({ family: "Check", state: cell.state });
    else if (cell.family === "verification") {
      flags.push({ family: "Verification", state: cell.state });
    } else if (cell.family === "coverage") flags.push({ family: "Coverage", state: "gap" });
  }
  // On a tie the earlier family wins: what the backup service says first, a bare gap last.
  const order = ["Backup flag", "Check", "Verification", "Coverage"];
  flags.sort((a, b) => order.indexOf(a.family) - order.indexOf(b.family));
  return topFlag(flags);
}

function serviceRow(entry: CatalogEntryView, row: CoverageRow | undefined): TreeNode {
  return {
    id: `service:${entry.name}`,
    kind: "service",
    name: entry.displayName ?? entry.name,
    to: serviceAddress(entry.name),
    flag: serviceFlag(row),
    children: [],
  };
}

function stackRows(
  host: RuntimeHostState,
  named: (stack: string) => string,
  services: ReadonlyMap<string, TreeNode[]>,
): TreeNode[] {
  return host.stacks.map((summary) => {
    const pill = stackFlagPill(host, summary);
    const children = services.get(`${host.name}/${summary.name}`) ?? [];
    const own = pill ? [asFlag(pill)] : [];
    return {
      id: `stack:${host.name}/${summary.name}`,
      kind: "stack",
      name: named(summary.name),
      to: stackAddress(host.name, summary.name),
      flag: topFlag([...own, ...children.flatMap((c) => (c.flag ? [c.flag] : []))]),
      children,
    };
  });
}

const worst = (rows: readonly TreeNode[]): TreeFlag | null =>
  topFlag(rows.flatMap((r) => (r.flag ? [r.flag] : [])));

/** A share row's flag: a client mount that is down, else its Capacity when filling or full. */
function shareFlag(share: ShareView): TreeFlag | null {
  const flags: TreeFlag[] = [{ family: "Capacity", state: share.capacity }];
  for (const m of share.mounts) {
    if (m.state === "stale" || m.state === "missing" || m.state === "read-only") {
      flags.push({ family: "Check", state: "down", detail: m.state });
    }
  }
  return topFlag(flags);
}

/**
 * The "Shares" group (spec 060, spec 082 D5): Shares, then one row per NAS instance, then that
 * instance's shares. An instance with no readable share still has its row (its declared shares
 * are on its page). Null when there is nothing to show.
 */
function sharesGroup(
  shares: readonly ShareView[],
  storageInstances: readonly StorageInstanceView[],
): TreeNode | null {
  const names = [
    ...new Set([...storageInstances.map((i) => i.name), ...shares.map((s) => s.instance)]),
  ];
  if (names.length === 0) return null;
  const children: TreeNode[] = names.map((instance) => {
    const own: TreeNode[] = shares
      .filter((s) => s.instance === instance)
      .map((s) => ({
        id: s.key,
        kind: "share" as const,
        name: s.name,
        to: shareAddress(s.instance, s.name),
        flag: shareFlag(s),
        children: [],
      }));
    const view = storageInstances.find((i) => i.name === instance);
    const down: TreeFlag | null =
      view && !view.reachable ? { family: "Check", state: "down", detail: "unreachable" } : null;
    return {
      id: `group:shares:${instance}`,
      kind: "group" as const,
      name: instance,
      to: instanceAddress(instance),
      flag: topFlag([...(down ? [down] : []), ...own.flatMap((r) => (r.flag ? [r.flag] : []))]),
      children: own,
    };
  });
  return {
    id: "group:shares",
    kind: "group",
    name: "Shares",
    to: SHARES_ADDRESS,
    flag: worst(children),
    children,
  };
}

export const ENGINES_ADDRESS = "/estate/engines";
export const engineAddress = (name: string): string =>
  `${ENGINES_ADDRESS}/${encodeURIComponent(name)}`;

/**
 * The "Context engines" group (spec 082 D9): one row per engine, in configuration order. Null when
 * no engine is configured, so there is no group.
 */
function enginesGroup(engines: readonly EngineSummary[]): TreeNode | null {
  if (engines.length === 0) return null;
  const children: TreeNode[] = engines.map((e) => ({
    id: `engine:${e.name}`,
    kind: "engine" as const,
    name: e.name,
    to: engineAddress(e.name),
    flag: topFlag([{ family: "Engine", state: e.state }]),
    children: [],
    ...(e.personal ? { personal: true as const } : {}),
  }));
  return {
    id: "group:engines",
    kind: "group",
    name: "Context engines",
    to: ENGINES_ADDRESS,
    flag: worst(children),
    children,
  };
}

/**
 * The "Unadopted" group (spec 129): one row per device discovery found that no known entity accounts
 * for. Null when there are none, so there is no group. Each row is a device-unknown flag: an action
 * state, not a failure.
 */
function unadoptedGroup(devices: readonly DeviceView[]): TreeNode | null {
  const unknown = devices.filter((d) => d.state === "unknown");
  if (unknown.length === 0) return null;
  const children: TreeNode[] = unknown.map((d) => ({
    id: `device:${d.key}`,
    kind: "device" as const,
    name: deviceLabel(d),
    to: deviceAddress(d.key),
    flag: topFlag([{ family: "Device", state: "unknown", declared: true }]),
    children: [],
  }));
  return {
    id: "group:unadopted",
    kind: "group",
    name: "Unadopted",
    to: DEVICES_ADDRESS,
    flag: worst(children),
    children,
  };
}

/**
 * Builds the tree from the inventory, the backup subjects, (spec 044) the runtime hosts and (spec
 * 046) the service catalog. Rows keep the inventory's order. A host's stacks sit under the VM it
 * runs on; a host with no VM in the inventory goes in a "Hosts" group at the end of the realm. A
 * service sits under its stack, or under the VM its host or VM id names; one with no place the tree
 * knows goes in a "Services" group after that. `realmName` defaults to "Estate" (spec assumption:
 * the realm name comes from configuration when there is one).
 */
export function buildEstateTree(
  inventory: Pick<Inventory, "nodes" | "vms">,
  subjects: readonly SubjectStateView[],
  realmName = "Estate",
  hosts: readonly RuntimeHostState[] = [],
  catalog: ServiceTreeInput = { entries: [], rows: [] },
  shares: readonly ShareView[] = [],
  storageInstances: readonly StorageInstanceView[] = [],
  engines: readonly EngineSummary[] = [],
  devices: readonly DeviceView[] = [],
): TreeNode {
  const backupFlags = new Map(subjects.map((s) => [s.subject.key, s.flags]));
  const vmids = new Set(inventory.vms.map((vm) => vm.vmid));
  const stackKeys = new Set(hosts.flatMap((h) => h.stacks.map((s) => `${h.name}/${s.name}`)));
  const rowsByName = new Map(catalog.rows.map((r) => [r.service, r]));
  const onStack = new Map<string, TreeNode[]>();
  const onVm = new Map<number, TreeNode[]>();
  const loose: TreeNode[] = [];
  const push = <K>(map: Map<K, TreeNode[]>, key: K, node: TreeNode) =>
    map.set(key, [...(map.get(key) ?? []), node]);
  for (const entry of catalog.entries) {
    const node = serviceRow(entry, rowsByName.get(entry.name));
    const p = entry.placement;
    if (p && "stack" in p && stackKeys.has(p.stack)) push(onStack, p.stack, node);
    else if (p && "vmid" in p && vmids.has(p.vmid)) push(onVm, p.vmid, node);
    else if (p && "host" in p) {
      const vmid = hosts.find((h) => h.name === p.host)?.vmid ?? null;
      if (vmid !== null && vmids.has(vmid)) push(onVm, vmid, node);
      else loose.push(node);
    } else loose.push(node);
  }

  const nodes: TreeNode[] = inventory.nodes.map((node) => {
    const vms: TreeNode[] = inventory.vms
      .filter((vm) => vm.node === node.name)
      .map((vm) => {
        const stacks = hosts
          .filter((h) => h.vmid === vm.vmid)
          .flatMap((h) => stackRows(h, (n) => n, onStack));
        const direct = onVm.get(vm.vmid) ?? [];
        const own: TreeFlag[] = [
          { family: "VM", state: vm.status },
          ...(backupFlags.get(`vm:${vm.vmid}`) ?? []).map(
            (state): TreeFlag => ({ family: "Backup flag", state }),
          ),
        ];
        const childFlag = worst([...stacks, ...direct]);
        if (childFlag) own.push(childFlag);
        return {
          id: `vm:${vm.vmid}`,
          kind: "vm",
          name: vm.name,
          to: vmAddress(vm.vmid),
          flag: topFlag(own),
          children: [...stacks, ...direct],
        };
      });
    const flags: TreeFlag[] = [{ family: "Node", state: node.status }];
    for (const vm of vms) if (vm.flag) flags.push(vm.flag);
    return {
      id: `node:${node.name}`,
      kind: "node",
      name: node.name,
      to: nodeAddress(node.name),
      flag: topFlag(flags),
      children: vms,
    };
  });
  const unplaced = hosts.filter((h) => h.vmid === null || !vmids.has(h.vmid));
  const hostStacks = unplaced.flatMap((h) => stackRows(h, (n) => `${h.name}/${n}`, onStack));
  const children: TreeNode[] = [...nodes];
  if (hostStacks.length > 0) {
    children.push({
      id: "group:hosts",
      kind: "group",
      name: "Hosts",
      to: estatePath,
      flag: worst(hostStacks),
      children: hostStacks,
    });
  }
  if (loose.length > 0) {
    children.push({
      id: "group:services",
      kind: "group",
      name: "Services",
      to: estatePath,
      flag: worst(loose),
      children: loose,
    });
  }
  const sharesRow = sharesGroup(shares, storageInstances);
  if (sharesRow) children.push(sharesRow);
  const enginesRow = enginesGroup(engines);
  if (enginesRow) children.push(enginesRow);
  const unadoptedRow = unadoptedGroup(devices);
  if (unadoptedRow) children.push(unadoptedRow);
  return {
    id: "realm",
    kind: "realm",
    name: realmName,
    to: estatePath,
    flag: worst(children),
    children,
  };
}
