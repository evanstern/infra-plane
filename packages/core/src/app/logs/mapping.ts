// Entity mapping for logs (spec 061, research R3). The log-query port speaks labels; this maps the
// entity keys the product uses to grouped label selectors (AND inside a group, OR between groups)
// through the configured label names, and maps a stored line's labels back to the narrowest entity
// the inventory knows. Pure: the caller hands in the world as it is read now.
import type { LabelSelector } from "../../ports/log-query.js";
import type { CatalogPlacement } from "../../ports/service-catalog.js";
import {
  type ParsedEntity,
  type PlacementWorld,
  parseHealthEntityKey,
} from "../health-placement.js";
import type { RuntimeInventoryService } from "../runtime-inventory.js";

/** The label names the deployment's collector uses (`IP_LOGS_FILE` `labels`). */
export interface LogLabels {
  readonly host: string;
  readonly container: string;
  readonly project: string;
  readonly service: string;
  readonly level: string;
}

export const DEFAULT_LOG_LABELS: LogLabels = {
  host: "host",
  container: "container_name",
  project: "compose_project",
  service: "service",
  level: "level",
};

/** The placement world plus the hypervisor nodes and the catalog's services. */
export interface LogWorld extends PlacementWorld {
  readonly nodes: readonly string[];
  readonly services: readonly {
    readonly name: string;
    readonly placement: CatalogPlacement | null;
  }[];
}

export type LogEntity = ParsedEntity | { readonly kind: "service"; readonly name: string };

/** Null when `key` is not an entity key the log store can be asked about. */
export const parseLogEntityKey = (key: string): LogEntity | null => {
  if (key.startsWith("service:")) {
    const name = key.slice("service:".length);
    return name === "" ? null : { kind: "service", name };
  }
  return parseHealthEntityKey(key);
};

export interface PlacedEntities {
  /** OR of AND-groups; empty when no key was given. */
  readonly groups: LabelSelector[][];
  /** Keys that cannot be placed, in the order given. */
  readonly unplaced: string[];
}

const hostGroup = (labels: LogLabels, host: string): LabelSelector[] => [
  { label: labels.host, value: host },
];

export const placeEntities = (
  world: LogWorld,
  labels: LogLabels,
  keys: readonly string[],
): PlacedEntities => {
  const groups: LabelSelector[][] = [];
  const unplaced: string[] = [];
  const seen = new Set<string>();
  const add = (g: LabelSelector[]): void => {
    const id = JSON.stringify(g);
    if (seen.has(id)) return;
    seen.add(id);
    groups.push(g);
  };

  // The runtime hosts placed on a VM, then the VM's own name; null when the VM is unknown.
  const vmGroups = (vmid: number): LabelSelector[][] | null => {
    const out = world.hosts.filter((h) => h.vmid === vmid).map((h) => hostGroup(labels, h.name));
    const vm = world.vms.find((v) => v.vmid === vmid);
    if (vm) out.push(hostGroup(labels, vm.name));
    return out.length > 0 ? out : null;
  };
  const stackGroups = (host: string, name: string): LabelSelector[] => [
    { label: labels.host, value: host },
    { label: labels.project, value: name },
  ];

  const place = (key: string): LabelSelector[][] | null => {
    const e = parseLogEntityKey(key);
    if (!e) return null;
    switch (e.kind) {
      case "node":
        return [hostGroup(labels, e.name)];
      case "host":
        return world.hosts.some((h) => h.name === e.name) ? [hostGroup(labels, e.name)] : null;
      case "vm":
        return vmGroups(e.vmid);
      case "stack":
        return world.stacks.some((s) => s.host === e.host && s.name === e.name)
          ? [stackGroups(e.host, e.name)]
          : null;
      case "workload": {
        const w = world.workloads.find((x) => x.host === e.host && x.id === e.id);
        return w
          ? [
              [
                { label: labels.host, value: w.host },
                { label: labels.container, value: w.name },
              ],
            ]
          : null;
      }
      case "share":
        // A NAS share is not a log source of its own (spec 060); the log store cannot place it.
        return null;
      case "service": {
        const s = world.services.find((x) => x.name === e.name);
        if (!s) return null;
        const p = s.placement;
        if (p === null) return [[{ label: labels.service, value: s.name }]];
        if ("vmid" in p) return vmGroups(p.vmid);
        if ("host" in p) return [hostGroup(labels, p.host)];
        const stacks = world.stacks.filter((x) => x.name === p.stack);
        return stacks.length > 0
          ? stacks.map((x) => stackGroups(x.host, x.name))
          : [[{ label: labels.project, value: p.stack }]];
      }
    }
  };

  for (const key of keys) {
    const g = place(key);
    if (g === null) unplaced.push(key);
    else for (const group of g) add(group);
  }
  return { groups, unplaced };
};

/** The narrowest entity a stored line's labels name; null for a line the inventory cannot place. */
export const entityOfLine = (
  world: LogWorld,
  labels: LogLabels,
  line: Readonly<Record<string, string>>,
): string | null => {
  const host = line[labels.host];
  if (host === undefined || host === "") return null;
  const container = line[labels.container];
  const project = line[labels.project];
  if (container) {
    const w = world.workloads.find(
      (x) => x.host === host && (x.name === container || x.id === container),
    );
    if (w) return `workload:${w.host}/${w.id}`;
  }
  if (project && world.stacks.some((s) => s.host === host && s.name === project))
    return `stack:${host}/${project}`;
  const h = world.hosts.find((x) => x.name === host);
  if (h) return h.vmid === null ? `host:${h.name}` : `vm:${h.vmid}`;
  const vm = world.vms.find((x) => x.name === host);
  if (vm) return `vm:${vm.vmid}`;
  if (world.nodes.includes(host)) return `node:${host}`;
  return null;
};

/** What the world is read from; each part is optional (no runtime, no catalog, no hypervisor). */
export interface LogWorldSources {
  readonly inventory?: {
    snapshot(): {
      readonly nodes: readonly { readonly name: string }[];
      readonly vms: readonly { readonly ref: { readonly vmid: number }; readonly name: string }[];
    };
  };
  readonly runtime?: RuntimeInventoryService;
  readonly catalog?: {
    list(): Promise<{
      readonly entries: readonly {
        readonly name: string;
        readonly placement: CatalogPlacement | null;
      }[];
    }>;
  };
}

/** The world as it is now, from the inventory services. A catalog that cannot be read adds nothing. */
export const readLogWorld = async (s: LogWorldSources): Promise<LogWorld> => {
  const snap = s.inventory?.snapshot();
  const hosts = s.runtime?.hosts() ?? [];
  const stacks: { host: string; name: string }[] = [];
  const workloads: { host: string; id: string; name: string; stack: string }[] = [];
  for (const h of hosts)
    for (const st of h.stacks) {
      stacks.push({ host: h.name, name: st.name });
      for (const w of s.runtime?.stack(h.name, st.name)?.workloads ?? [])
        workloads.push({ host: h.name, id: w.id, name: w.name, stack: w.stack });
    }
  let services: { name: string; placement: CatalogPlacement | null }[] = [];
  try {
    const list = await s.catalog?.list();
    services = (list?.entries ?? []).map((e) => ({ name: e.name, placement: e.placement }));
  } catch {
    services = [];
  }
  return {
    nodes: (snap?.nodes ?? []).map((n) => n.name),
    vms: (snap?.vms ?? []).map((v) => ({ vmid: v.ref.vmid, name: v.name })),
    hosts: hosts.map((h) => ({ name: h.name, vmid: h.vmid })),
    stacks,
    workloads,
    services,
  };
};
