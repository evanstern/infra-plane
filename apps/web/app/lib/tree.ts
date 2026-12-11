// The estate tree's data (spec 032 D7, SPEC 5.5): realm, nodes and VMs, each row carrying its top
// flag. Pure: no React, no fetching. The tree component renders what this returns.
import { BACKUP_FLAGS, type RuntimeHostState, type SubjectStateView } from "@infra-plane/contracts";
import { findState, type Rung } from "@infra-plane/ui/lib/states";
import type { Inventory } from "~/lib/api";
import { type PillSpec, stackAddress, stackFlagPill } from "~/lib/runtime";

export type TreeKind = "realm" | "group" | "node" | "vm" | "stack";

/** A state worth a pill on a tree row: a family and a state of the state table. */
export interface TreeFlag {
  family: "Node" | "VM" | "Backup flag" | "Verification" | "Step";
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
}

const RUNG_RANK: Record<Rung, number> = { solid: 0, mid: 1, pale: 2 };

// The states that count as flags from what is built: a node that is not online, a VM whose state
// is unknown. Everything else (running, stopped, paused, online) is a plain state, not a flag.
const NODE_FLAG_STATES = new Set(["offline", "unknown"]);
const VM_FLAG_STATES = new Set(["unknown"]);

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

function stackRows(host: RuntimeHostState, named: (stack: string) => string): TreeNode[] {
  return host.stacks.map((summary) => {
    const pill = stackFlagPill(host, summary);
    return {
      id: `stack:${host.name}/${summary.name}`,
      kind: "stack",
      name: named(summary.name),
      to: stackAddress(host.name, summary.name),
      flag: pill ? asFlag(pill) : null,
      children: [],
    };
  });
}

const worst = (rows: readonly TreeNode[]): TreeFlag | null =>
  topFlag(rows.flatMap((r) => (r.flag ? [r.flag] : [])));

/**
 * Builds the tree from the inventory, the backup subjects and (spec 044) the runtime hosts. Rows
 * keep the inventory's order. A host's stacks sit under the VM it runs on; a host with no VM in the
 * inventory goes in a "Hosts" group at the end of the realm. `realmName` defaults to "Estate"
 * (spec assumption: the realm name comes from configuration when there is one).
 */
export function buildEstateTree(
  inventory: Pick<Inventory, "nodes" | "vms">,
  subjects: readonly SubjectStateView[],
  realmName = "Estate",
  hosts: readonly RuntimeHostState[] = [],
): TreeNode {
  const backupFlags = new Map(subjects.map((s) => [s.subject.key, s.flags]));
  const vmids = new Set(inventory.vms.map((vm) => vm.vmid));
  const nodes: TreeNode[] = inventory.nodes.map((node) => {
    const vms: TreeNode[] = inventory.vms
      .filter((vm) => vm.node === node.name)
      .map((vm) => {
        const stacks = hosts
          .filter((h) => h.vmid === vm.vmid)
          .flatMap((h) => stackRows(h, (n) => n));
        const own: TreeFlag[] = [
          { family: "VM", state: vm.status },
          ...(backupFlags.get(`vm:${vm.vmid}`) ?? []).map(
            (state): TreeFlag => ({ family: "Backup flag", state }),
          ),
        ];
        const stackFlag = worst(stacks);
        if (stackFlag) own.push(stackFlag);
        return {
          id: `vm:${vm.vmid}`,
          kind: "vm",
          name: vm.name,
          to: vmAddress(vm.vmid),
          flag: topFlag(own),
          children: stacks,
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
  const hostStacks = unplaced.flatMap((h) => stackRows(h, (n) => `${h.name}/${n}`));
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
  return {
    id: "realm",
    kind: "realm",
    name: realmName,
    to: estatePath,
    flag: worst(children),
    children,
  };
}
