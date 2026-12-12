// Dependency sources (spec 055, research R2): each reads one existing port service and yields
// entities and edges, `from` needing `to`. A source that cannot be read throws a `SourceFailure`
// naming why; the graph builder turns that into a `missing` entry instead of failing. Nothing
// here names a runtime or a hypervisor product.
import type {
  DependencyEdge,
  DependencyEntity,
  DependencySourceName,
} from "@infra-plane/contracts";
import type { CatalogSnapshot } from "../catalog.js";
import { hostKey, stackKey, vmKey, workloadKey } from "../health-placement.js";
import type { InventorySnapshot } from "../inventory.js";
import type { RuntimeHostSnapshot, RuntimeStackDetail } from "../runtime-inventory.js";

/** The slice of each service a source reads, so tests need only fakes of these. */
export interface DependencyInputs {
  readonly inventory: { snapshot(): InventorySnapshot };
  readonly runtime?: {
    hosts(): readonly RuntimeHostSnapshot[];
    stack(host: string, stack: string): RuntimeStackDetail | null;
  };
  readonly catalog?: { list(): Promise<CatalogSnapshot> };
}

export interface DependencySourceResult {
  readonly entities: readonly DependencyEntity[];
  readonly edges: readonly DependencyEdge[];
  /** Set when the source answered, but only in part (a runtime host that was unreachable). */
  readonly partial?: string;
}

export interface DependencySource {
  readonly name: DependencySourceName;
  /** Read the source; throw a `SourceFailure` (or anything) when it cannot be read at all. */
  read(): Promise<DependencySourceResult>;
}

export class SourceFailure extends Error {}

const nodeKey = (name: string): string => `node:${name}`;
const serviceKey = (name: string): string => `service:${name}`;

const discovered = (
  from: string,
  to: string,
  relation: DependencyEdge["relation"],
  via: string | null = null,
): DependencyEdge => ({ from, to, relation, origin: "discovered", via }) as DependencyEdge;

export const hypervisorSource = (inputs: DependencyInputs): DependencySource => ({
  name: "hypervisor",
  async read() {
    const snap = inputs.inventory.snapshot();
    if (snap.confirmedAt === null) {
      throw new SourceFailure("The hypervisor inventory has not been read yet.");
    }
    const entities: DependencyEntity[] = [];
    const edges: DependencyEdge[] = [];
    for (const n of snap.nodes) {
      entities.push({ key: nodeKey(n.name), kind: "node", name: n.name } as DependencyEntity);
    }
    for (const vm of snap.vms) {
      entities.push({ key: vmKey(vm.ref.vmid), kind: "vm", name: vm.name } as DependencyEntity);
      edges.push(discovered(vmKey(vm.ref.vmid), nodeKey(vm.ref.node), "runs-on"));
    }
    return {
      entities,
      edges,
      ...(snap.stale ? { partial: "The hypervisor inventory is stale." } : {}),
    };
  },
});

/** Resource users keyed `<host>\u0000<resource name>`; ordered pairs of distinct stacks that share one. */
const sharedBy = (
  users: ReadonlyMap<string, ReadonlySet<string>>,
  relation: "mounts-volume" | "joins-network",
): DependencyEdge[] => {
  const edges: DependencyEdge[] = [];
  for (const [id, stacks] of users) {
    const via = id.slice(id.indexOf("\u0000") + 1);
    const list = [...stacks].sort();
    for (const a of list)
      for (const b of list) if (a !== b) edges.push(discovered(a, b, relation, via));
  }
  return edges;
};

export const runtimeSource = (inputs: DependencyInputs): DependencySource => ({
  name: "runtime",
  async read() {
    const runtime = inputs.runtime;
    if (!runtime) throw new SourceFailure("The workload runtime is not configured.");
    const hosts = runtime.hosts();
    if (hosts.length === 0) throw new SourceFailure("The workload runtime is not configured.");
    const entities: DependencyEntity[] = [];
    const edges: DependencyEdge[] = [];
    const volumeUsers = new Map<string, Set<string>>();
    const networkUsers = new Map<string, Set<string>>();
    const unreachable: string[] = [];
    const use = (map: Map<string, Set<string>>, host: string, name: string, stack: string) => {
      const k = `${host}\u0000${name}`;
      map.set(k, (map.get(k) ?? new Set()).add(stack));
    };
    for (const h of hosts) {
      if (!h.reachable) unreachable.push(h.name);
      const hk = hostKey(h.name);
      entities.push({ key: hk, kind: "host", name: h.name } as DependencyEntity);
      if (h.vmid !== null) edges.push(discovered(hk, vmKey(h.vmid), "runs-on"));
      for (const s of h.stacks) {
        const d = runtime.stack(h.name, s.name);
        if (!d) continue;
        const sk = stackKey(h.name, s.name);
        entities.push({ key: sk, kind: "stack", name: s.name } as DependencyEntity);
        edges.push(discovered(sk, hk, "runs-on"));
        const ids = new Set(d.workloads.map((w) => w.id));
        for (const w of d.workloads) {
          const wk = workloadKey(h.name, w.id);
          entities.push({ key: wk, kind: "workload", name: w.name } as DependencyEntity);
          edges.push(discovered(wk, sk, "runs-on"));
        }
        for (const v of d.volumes ?? []) {
          if (v.mounts.some((m) => ids.has(m.workloadId))) use(volumeUsers, h.name, v.name, sk);
        }
        for (const n of d.networks ?? []) {
          if (n.workloadIds.some((id) => ids.has(id))) use(networkUsers, h.name, n.name, sk);
        }
      }
    }
    edges.push(
      ...sharedBy(volumeUsers, "mounts-volume"),
      ...sharedBy(networkUsers, "joins-network"),
    );
    return {
      entities,
      edges,
      ...(unreachable.length > 0
        ? { partial: `Runtime host ${unreachable.join(", ")} unreachable: stacks may be missing.` }
        : {}),
    };
  },
});

export const catalogSource = (inputs: DependencyInputs): DependencySource | null => {
  const catalog = inputs.catalog;
  if (!catalog) return null;
  return {
    name: "catalog",
    async read() {
      const snap = await catalog.list();
      const entities: DependencyEntity[] = [];
      const edges: DependencyEdge[] = [];
      for (const e of snap.entries) {
        const key = serviceKey(e.name);
        entities.push({ key, kind: "service", name: e.displayName ?? e.name } as DependencyEntity);
        const p = e.placement;
        if (p) {
          const to =
            "stack" in p ? `stack:${p.stack}` : "host" in p ? hostKey(p.host) : vmKey(p.vmid);
          edges.push({
            from: key,
            to,
            relation: "placed-on",
            origin: "declared",
            via: null,
          } as DependencyEdge);
        }
        for (const d of e.dependsOn ?? []) {
          edges.push({
            from: key,
            to: serviceKey(d.service),
            relation: "depends-on",
            origin: "declared",
            via: d.label,
          } as DependencyEdge);
        }
      }
      return {
        entities,
        edges,
        ...(snap.unreachable ? { partial: snap.unreachable } : {}),
      };
    },
  };
};
