// Placement (spec 045, research R7): maps a monitor's own names (a check's group and name, a
// metrics system's name) onto entity keys, and knows the entity tree used to roll health up
// (workload, stack, runtime host or VM). Pure: the caller hands in the world as it is read now.
//
// Entity keys: `vm:<vmid>`, `node:<name>`, `host:<runtime host>` (a runtime host that is not
// placed on a VM; one that is, is its VM), `stack:<host>/<stack>`, `workload:<host>/<id>`.
// `share:<instance>/<share>` (spec 060) is a root: it has no parent to roll up to.
// `service:` keys do not exist until TASK-46, so a `service` name rule places nothing.
import type { Vm } from "../ports/hypervisor.js";

export type ParsedEntity =
  | { readonly kind: "vm"; readonly vmid: number }
  | { readonly kind: "node" | "host"; readonly name: string }
  | { readonly kind: "stack"; readonly host: string; readonly name: string }
  | { readonly kind: "workload"; readonly host: string; readonly id: string }
  | { readonly kind: "share"; readonly instance: string; readonly name: string };

const POSITIVE_INT = /^[1-9][0-9]*$/;

/** Null when `key` is not an entity key this card knows how to place or roll up. */
export const parseHealthEntityKey = (key: string): ParsedEntity | null => {
  const at = key.indexOf(":");
  if (at <= 0) return null;
  const kind = key.slice(0, at);
  const rest = key.slice(at + 1);
  if (rest === "") return null;
  if (kind === "vm") return POSITIVE_INT.test(rest) ? { kind, vmid: Number(rest) } : null;
  if (kind === "node" || kind === "host") return { kind, name: rest };
  if (kind === "share") {
    const slash = rest.indexOf("/");
    if (slash <= 0 || slash === rest.length - 1) return null;
    return { kind, instance: rest.slice(0, slash), name: rest.slice(slash + 1) };
  }
  if (kind === "stack" || kind === "workload") {
    const slash = rest.indexOf("/");
    if (slash <= 0 || slash === rest.length - 1) return null;
    const host = rest.slice(0, slash);
    const tail = rest.slice(slash + 1);
    return kind === "stack" ? { kind, host, name: tail } : { kind, host, id: tail };
  }
  return null;
};

export const vmKey = (vmid: number): string => `vm:${vmid}`;
export const hostKey = (name: string): string => `host:${name}`;
export const stackKey = (host: string, stack: string): string => `stack:${host}/${stack}`;
export const workloadKey = (host: string, id: string): string => `workload:${host}/${id}`;

export interface PlacementRules {
  /** What a monitor's group names: a runtime host or a VM (first tried first), or nothing. */
  readonly group: "host" | "vm" | "ignore";
  /** What a monitor's name names within the group's host. */
  readonly name: "stack" | "service" | "workload" | "ignore";
  /** `"<group>/<name>"` (or the bare name when there is no group) to an entity key. */
  readonly overrides?: Readonly<Record<string, string>>;
}

export const DEFAULT_PLACEMENT: PlacementRules = { group: "host", name: "stack" };

export interface PlacementWorld {
  readonly vms: readonly { readonly vmid: number; readonly name: string }[];
  readonly hosts: readonly { readonly name: string; readonly vmid: number | null }[];
  readonly stacks: readonly { readonly host: string; readonly name: string }[];
  readonly workloads: readonly {
    readonly host: string;
    readonly id: string;
    readonly name: string;
    readonly stack: string;
  }[];
}

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** The entity of a runtime host: its VM when placed on one, else the host. */
const entityOfHost = (h: { name: string; vmid: number | null }): string =>
  h.vmid === null ? hostKey(h.name) : vmKey(h.vmid);

interface Scope {
  readonly key: string;
  /** The runtime hosts the scope covers (a VM covers the hosts placed on it). */
  readonly hosts: readonly string[];
}

const scopeOf = (world: PlacementWorld, rule: "host" | "vm", group: string): Scope | null => {
  const host = (): Scope | null => {
    const h = world.hosts.find((x) => same(x.name, group));
    return h ? { key: entityOfHost(h), hosts: [h.name] } : null;
  };
  const vm = (): Scope | null => {
    const v = world.vms.find((x) => same(x.name, group));
    return v
      ? {
          key: vmKey(v.vmid),
          hosts: world.hosts.filter((h) => h.vmid === v.vmid).map((h) => h.name),
        }
      : null;
  };
  return rule === "host" ? (host() ?? vm()) : (vm() ?? host());
};

const overrideOf = (rules: PlacementRules, id: string): string | null => {
  const key = rules.overrides?.[id];
  return key !== undefined && parseHealthEntityKey(key) !== null ? key : null;
};

/** The entity a check belongs to, or null when it cannot be placed. */
export const placeCheck = (
  world: PlacementWorld,
  rules: PlacementRules,
  check: { readonly group: string | null; readonly name: string },
): string | null => {
  const forced = overrideOf(rules, check.group ? `${check.group}/${check.name}` : check.name);
  if (forced) return forced;
  if (rules.group === "ignore" || check.group === null) return null;
  const scope = scopeOf(world, rules.group, check.group);
  if (!scope) return null;
  switch (rules.name) {
    case "service":
      return null;
    case "ignore":
      return scope.key;
    case "stack": {
      const s = world.stacks.find((x) => scope.hosts.includes(x.host) && same(x.name, check.name));
      return s ? stackKey(s.host, s.name) : scope.key;
    }
    case "workload": {
      const w = world.workloads.find(
        (x) => scope.hosts.includes(x.host) && (same(x.name, check.name) || x.id === check.name),
      );
      return w ? workloadKey(w.host, w.id) : scope.key;
    }
  }
};

/** The entity of a metrics system, by its name: a runtime host or a VM. */
export const placeHost = (
  world: PlacementWorld,
  rules: PlacementRules,
  name: string,
): string | null => {
  const forced = overrideOf(rules, name);
  if (forced) return forced;
  if (rules.group === "ignore") return null;
  return scopeOf(world, rules.group, name)?.key ?? null;
};

/** The entity one level up the tree; null at a root (a VM, a host or a node). */
export const parentOf = (world: PlacementWorld, key: string): string | null => {
  const e = parseHealthEntityKey(key);
  if (!e) return null;
  const hostEntity = (host: string): string => {
    const h = world.hosts.find((x) => x.name === host);
    return h ? entityOfHost(h) : hostKey(host);
  };
  if (e.kind === "stack") return hostEntity(e.host);
  if (e.kind === "workload") {
    const w = world.workloads.find((x) => x.host === e.host && x.id === e.id);
    return w ? stackKey(w.host, w.stack) : hostEntity(e.host);
  }
  return null;
};

/** True when `entity` is `ancestor` or sits anywhere below it. */
export const isWithin = (world: PlacementWorld, entity: string, ancestor: string): boolean => {
  let at: string | null = entity;
  for (let depth = 0; at !== null && depth < 8; depth++) {
    if (at === ancestor) return true;
    at = parentOf(world, at);
  }
  return false;
};

/**
 * The placement world as it is read now: runtime hosts, stacks and workloads from the runtime
 * inventory, VMs from the hypervisor snapshot. Either may be absent. Shared by the health service
 * and the alert service (spec 059, research R3), so both place a name on the same entity.
 */
export const placementWorldOf = (
  runtime:
    | {
        hosts(): readonly {
          readonly name: string;
          readonly vmid: number | null;
          readonly stacks: readonly { readonly name: string }[];
        }[];
        stack(
          host: string,
          stack: string,
        ): {
          readonly workloads: readonly {
            readonly id: string;
            readonly name: string;
            readonly stack: string;
          }[];
        } | null;
      }
    | undefined,
  vms: { snapshot(): { readonly vms: readonly Vm[] } } | undefined,
): PlacementWorld => {
  const hosts = runtime?.hosts() ?? [];
  const stacks: { host: string; name: string }[] = [];
  const workloads: { host: string; id: string; name: string; stack: string }[] = [];
  for (const h of hosts) {
    for (const s of h.stacks) {
      stacks.push({ host: h.name, name: s.name });
      for (const w of runtime?.stack(h.name, s.name)?.workloads ?? []) {
        workloads.push({ host: h.name, id: w.id, name: w.name, stack: w.stack });
      }
    }
  }
  return {
    vms: (vms?.snapshot().vms ?? []).map((v) => ({ vmid: v.ref.vmid, name: v.name })),
    hosts: hosts.map((h) => ({ name: h.name, vmid: h.vmid })),
    stacks,
    workloads,
  };
};
