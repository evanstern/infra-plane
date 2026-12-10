// Read models both agent-facing surfaces serve: the HTTP API (apps/api) and the MCP tools
// (apps/mcp) answer the same questions with the same bodies, and neither imports the other
// (spec 027, FR-004). They are plain functions over core ports and contract view types; each
// takes only the members it reads, so any services object that has them fits.
import type {
  AuditEntryView,
  AuditPage,
  DeepReadonly,
  InventoryVm,
  PlanView,
  SnapshotListView,
  SnapshotView,
} from "@infra-plane/contracts";
import {
  AUDIT_OUTCOMES,
  type AuditEntry,
  type AuditOutcome,
  isAuditOutcome,
} from "../domain/audit.js";
import { GateError, type PlanRecord } from "../domain/plan.js";
import {
  type HypervisorPort,
  isPortError,
  type RecordStorePort,
  type Snapshot,
  type Vm,
} from "../ports/index.js";
import { type AuditFilter, queryAudit } from "./audit-service.js";
import type { InventoryService, InventorySnapshot } from "./inventory.js";

// ---------------------------------------------------------------------------------- audit

/** Entries per page. */
export const AUDIT_PAGE_SIZE = 50;

export type AuditEntryJson = DeepReadonly<AuditEntryView>;

const iso = (d: unknown): string => (d instanceof Date ? d.toISOString() : String(d));

/** An entry with `at` and `createdAt` as ISO strings (the Postgres store returns `at` as one). */
export const auditEntryJson = (e: AuditEntry) =>
  ({
    ...e,
    at: iso(e.at),
    createdAt: iso(e.createdAt),
  }) satisfies AuditEntryJson;

export interface AuditQuery {
  readonly filter: AuditFilter;
  readonly cursor?: string;
}

/** Raw filter values as they arrive from a query string or tool arguments. */
export interface RawAuditQuery {
  readonly from?: unknown;
  readonly to?: unknown;
  readonly actor?: unknown;
  readonly vmid?: unknown;
  readonly outcome?: unknown;
  readonly planId?: unknown;
  readonly cursor?: unknown;
}

const present = (v: unknown): boolean => v !== undefined && v !== null && v !== "";

const text = (name: string, v: unknown): string => {
  if (typeof v !== "string") throw new GateError("bad-input", `${name} must be a string`);
  return v;
};

const time = (name: string, v: unknown): Date => {
  const d = new Date(text(name, v));
  if (Number.isNaN(d.getTime())) {
    throw new GateError("bad-input", `${name} must be an ISO-8601 date-time`);
  }
  return d;
};

/** Validates raw filters; throws GateError("bad-input") naming the first bad one. */
export const parseAuditQuery = (raw: RawAuditQuery): AuditQuery => {
  const filter: {
    from?: Date;
    to?: Date;
    actor?: string;
    vmid?: number;
    outcome?: AuditOutcome;
    planId?: string;
  } = {};
  if (present(raw.from)) filter.from = time("from", raw.from);
  if (present(raw.to)) filter.to = time("to", raw.to);
  if (present(raw.actor)) filter.actor = text("actor", raw.actor);
  if (present(raw.vmid)) {
    const n = typeof raw.vmid === "string" && /^\d+$/.test(raw.vmid) ? Number(raw.vmid) : raw.vmid;
    if (typeof n !== "number" || !Number.isInteger(n) || n <= 0) {
      throw new GateError("bad-input", "vmid must be a positive integer");
    }
    filter.vmid = n;
  }
  if (present(raw.outcome)) {
    if (!isAuditOutcome(raw.outcome)) {
      throw new GateError("bad-input", `outcome must be one of ${AUDIT_OUTCOMES.join(", ")}`);
    }
    filter.outcome = raw.outcome;
  }
  if (present(raw.planId)) filter.planId = text("planId", raw.planId);
  return present(raw.cursor) ? { filter, cursor: text("cursor", raw.cursor) } : { filter };
};

/** One page of matching entries, newest first. */
export const runAuditQuery = async (
  services: { readonly store: RecordStorePort },
  q: AuditQuery,
): Promise<DeepReadonly<AuditPage>> => {
  try {
    const page = await queryAudit(services.store, q.filter, {
      limit: AUDIT_PAGE_SIZE,
      ...(q.cursor !== undefined ? { cursor: q.cursor } : {}),
    });
    return { entries: page.items.map(auditEntryJson), nextCursor: page.nextCursor };
  } catch (err) {
    if (isPortError(err, "Invalid")) throw new GateError("bad-input", "invalid cursor");
    if (isPortError(err, "Unreachable")) {
      throw new GateError("unreachable", "record store unreachable; try again");
    }
    throw err;
  }
};

// ------------------------------------------------------------------------------ inventory

/** A read older than this is refreshed before it is served (the active poll interval). */
const FRESH_MS = 5_000;

export type VmJson = DeepReadonly<InventoryVm>;

export const vmJson = (vm: Vm) =>
  ({
    node: vm.ref.node,
    vmid: vm.ref.vmid,
    name: vm.name,
    status: vm.status,
    lock: vm.lock,
    cpu: vm.cpu,
    memory: vm.memory,
    disk: vm.disk,
    uptimeSec: vm.uptimeSec,
    observedAt: vm.observedAt.toISOString(),
  }) satisfies VmJson;

/** Starts the shared poll on first use and returns a snapshot no older than one active interval. */
export const currentInventory = async (services: {
  readonly inventory: InventoryService;
  readonly clock: () => Date;
}): Promise<InventorySnapshot> => {
  const { inventory, clock } = services;
  inventory.start();
  const at = inventory.snapshot().confirmedAt;
  if (at === null || clock().getTime() - at.getTime() > FRESH_MS) await inventory.refreshNow();
  return inventory.snapshot();
};

// ------------------------------------------------------------------------------------ plans

/** JSON view of a plan. Dates are already ISO strings except createdAt. */
export const planJson = (p: PlanRecord) =>
  ({
    ...p,
    createdAt: p.createdAt instanceof Date ? p.createdAt.toISOString() : p.createdAt,
  }) satisfies DeepReadonly<PlanView>;

// -------------------------------------------------------------------------------- snapshots

export type SnapshotsJson = DeepReadonly<SnapshotListView>;

const snapshotJson = (s: Snapshot) =>
  ({
    name: s.name,
    takenAt: s.takenAt.toISOString(),
    description: s.description,
    includesMemory: s.includesMemory,
    parent: s.parent,
  }) satisfies DeepReadonly<SnapshotView>;

/** Lists a VM's snapshots, newest first. Throws GateError not-found | unreachable | bad-input. */
export const listVmSnapshots = async (
  services: {
    readonly inventory: InventoryService;
    readonly clock: () => Date;
    readonly hypervisor: HypervisorPort;
  },
  vmid: number,
): Promise<SnapshotsJson> => {
  if (!Number.isInteger(vmid) || vmid <= 0) {
    throw new GateError("bad-input", "vmid must be a positive integer");
  }
  const inv = await currentInventory(services);
  const vm = inv.vms.find((v) => v.ref.vmid === vmid);
  if (!vm) {
    // A missing VM in an unconfirmed or stale listing may only mean the hypervisor is down.
    if (inv.stale || inv.confirmedAt === null) {
      throw new GateError("unreachable", "hypervisor unreachable; try again");
    }
    throw new GateError("not-found", `no such VM: ${vmid}`);
  }
  let snapshots: Snapshot[];
  try {
    snapshots = await services.hypervisor.listSnapshots(vm.ref);
  } catch (err) {
    if (isPortError(err, "Unreachable")) {
      throw new GateError("unreachable", "hypervisor unreachable; try again");
    }
    if (isPortError(err, "NotFound")) throw new GateError("not-found", `no such VM: ${vmid}`);
    throw err;
  }
  return {
    vm: { vmid: vm.ref.vmid, node: vm.ref.node, name: vm.name },
    // Reversed first so equal timestamps keep the hypervisor's later-is-newer order.
    snapshots: [...snapshots]
      .reverse()
      .sort((a, b) => b.takenAt.getTime() - a.takenAt.getTime())
      .map(snapshotJson),
  };
};
