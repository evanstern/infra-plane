// Resource keys and the inventory tree (ADR-0100 decision 4). A scope names an entity key; it
// covers what the inventory places under it: node -> VMs -> runtime hosts -> stacks -> workloads;
// a storage instance -> its shares; a service -> what the catalog places it on.
import type { PlanRecord } from "../../domain/plan.js";
import { ESTATE_RESOURCE } from "../../ports/authorization.js";
import { parseHealthEntityKey } from "../health-placement.js";

/** The ancestors of an entity key, nearest first, without `estate`. */
export interface Parentage {
  ancestors(key: string): Promise<readonly string[]> | readonly string[];
}

export interface ParentageSources {
  readonly vms?: () => readonly { readonly vmid: number; readonly node: string }[];
  readonly hosts?: () => readonly {
    readonly name: string;
    readonly vmid: number | null;
    readonly stacks: readonly string[];
  }[];
  /** The stack a workload runs in, or null when unknown. */
  readonly workloadStack?: (host: string, id: string) => string | null;
  /** What a service is placed on, as an entity key; null when unplaced. */
  readonly servicePlacement?: (name: string) => Promise<string | null> | string | null;
}

const MAX_DEPTH = 8;

/** Builds the tree from live reads; each lookup is a read of the services the caller passes in. */
export const createParentage = (src: ParentageSources): Parentage => {
  const nodeOf = (vmid: number): string | null => {
    const vm = src.vms?.().find((v) => v.vmid === vmid);
    return vm ? `node:${vm.node}` : null;
  };
  const parent = async (key: string): Promise<string | null> => {
    const at = key.indexOf(":");
    if (at <= 0) return null;
    const kind = key.slice(0, at);
    if (kind === "vm") {
      const e = parseHealthEntityKey(key);
      return e?.kind === "vm" ? nodeOf(e.vmid) : null;
    }
    if (kind === "host") {
      const h = src.hosts?.().find((x) => `host:${x.name}` === key);
      return h && h.vmid !== null ? `vm:${h.vmid}` : null;
    }
    if (kind === "stack") {
      const e = parseHealthEntityKey(key);
      if (e?.kind !== "stack") return null;
      const h = src.hosts?.().find((x) => x.name === e.host);
      return h && h.vmid !== null ? `vm:${h.vmid}` : `host:${e.host}`;
    }
    if (kind === "workload") {
      const e = parseHealthEntityKey(key);
      if (e?.kind !== "workload") return null;
      const stack = src.workloadStack?.(e.host, e.id) ?? null;
      if (stack !== null) return `stack:${e.host}/${stack}`;
      const h = src.hosts?.().find((x) => x.name === e.host);
      return h && h.vmid !== null ? `vm:${h.vmid}` : `host:${e.host}`;
    }
    if (kind === "share") {
      const e = parseHealthEntityKey(key);
      return e?.kind === "share" ? `instance:${e.instance}` : null;
    }
    if (kind === "service") return (await src.servicePlacement?.(key.slice(at + 1))) ?? null;
    return null;
  };
  return {
    async ancestors(key) {
      const out: string[] = [];
      let at: string | null = key;
      for (let depth = 0; depth < MAX_DEPTH; depth++) {
        at = await parent(at);
        if (at === null || at === key || out.includes(at)) break;
        out.push(at);
      }
      return out;
    },
  };
};

/** A parentage with no tree: every entity sits directly under the estate. */
export const flatParentage: Parentage = { ancestors: () => [] };

const asKey = (v: unknown): string | null =>
  typeof v === "string" && /^[a-z]+:.+/.test(v) ? v : null;

/**
 * The entity an operation's input names, or `estate` when it names none. Looks at `vmid`, an
 * entity key in `entity` / `key` / `target`, a runtime `host` with `stack` or `workloadId`, `node`
 * and `share`.
 */
export const resourceKeyOfInput = (input: unknown): string => {
  if (input === null || typeof input !== "object") return ESTATE_RESOURCE;
  const i = input as Record<string, unknown>;
  if (typeof i.vmid === "number" && Number.isInteger(i.vmid) && i.vmid > 0) return `vm:${i.vmid}`;
  for (const f of ["entity", "entityKey", "key", "target"]) {
    const k = asKey(i[f]);
    if (k !== null) return k;
  }
  if (typeof i.host === "string" && i.host !== "") {
    const host = i.host.startsWith("vm:") ? i.host : `host:${i.host}`;
    if (typeof i.stack === "string" && i.stack !== "" && !i.host.startsWith("vm:")) {
      return `stack:${i.host}/${i.stack}`;
    }
    if (typeof i.workloadId === "string" && i.workloadId !== "" && !i.host.startsWith("vm:")) {
      return `workload:${i.host}/${i.workloadId}`;
    }
    return host;
  }
  if (typeof i.node === "string" && i.node !== "") return `node:${i.node}`;
  if (typeof i.instance === "string" && typeof i.share === "string") {
    return `share:${i.instance}/${i.share}`;
  }
  return ESTATE_RESOURCE;
};

/** The entity a plan is about; `estate` for a plan that targets no inventory entity. */
export const planResourceKey = (plan: Pick<PlanRecord, "target" | "vmid">): string => {
  const t = plan.target as unknown as Record<string, unknown>;
  switch (t.kind) {
    case "workload":
      return `workload:${String(t.host)}/${String(t.workloadId)}`;
    case "stack":
      return `stack:${String(t.host)}/${String(t.stack)}`;
    case "host-command":
      // A host command runs on one entity (a host or a VM): the plan is about that entity.
      return asKey(t.entity) ?? (plan.vmid !== null ? `vm:${plan.vmid}` : ESTATE_RESOURCE);
    case "node":
      // A hypervisor node's housekeeping plan (ADR-0093) is about that node.
      return typeof t.node === "string" && t.node !== "" ? `node:${t.node}` : ESTATE_RESOURCE;
    case "discovery":
      // A device plan is about that device's own key; a scan is estate-wide (ADR-0120).
      return t.subject === "device" && typeof t.key === "string" && t.key !== ""
        ? `device:${t.key}`
        : ESTATE_RESOURCE;
    case "mount":
      return typeof t.share === "string" && t.share.includes("/")
        ? `share:${t.share}`
        : plan.vmid !== null
          ? `vm:${plan.vmid}`
          : ESTATE_RESOURCE;
    default:
      return plan.vmid !== null && plan.vmid !== undefined ? `vm:${plan.vmid}` : ESTATE_RESOURCE;
  }
};

/** An audit entry's target as the entity it names, or null when it names none. */
export const resourceKeyOfTarget = (
  target: Readonly<Record<string, unknown>> | null | undefined,
): string | null => {
  if (target === null || target === undefined) return null;
  const k = resourceKeyOfInput(target);
  return k === ESTATE_RESOURCE ? null : k;
};
