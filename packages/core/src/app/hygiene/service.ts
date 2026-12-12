// The hygiene service (spec 048 D6, D7): serves one host's view and the report, from the latest
// stored collections. It never contacts a host; collection is the `hygiene.collect` job's work.
import {
  HOST_ENTITY_PATTERN,
  type HostFacts,
  HYGIENE_STATES,
  type HygieneAttempt,
  type HygieneEntityView,
  type HygieneKeyRow,
  type HygieneReportView,
  type HygieneRow,
} from "@infra-plane/contracts";
import { GateError } from "../../domain/plan.js";
import type { HostActionsPort } from "../../ports/host-actions.js";
import type { HostFactsPort } from "../../ports/host-facts.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import type { InventoryService } from "../inventory.js";
import { createHostFactsStore, type HostFactsRecord } from "./records.js";
import { deriveHygieneState } from "./state.js";

export interface HygieneService {
  /** Throws a GateError `hygiene.bad_entity` for a key that is not `vm:<vmid>` or `node:<name>`. */
  entity(key: string): Promise<HygieneEntityView>;
  /** One row for every target the source reaches, and the key table across hosts. */
  report(): Promise<HygieneReportView>;
}

export interface HygieneServiceOptions {
  readonly store: RecordStorePort;
  /** The source of the targets; the service lists its targets and never collects. */
  readonly port: Pick<HostFactsPort, "targets" | "refresh">;
  readonly inventory: Pick<InventoryService, "snapshot">;
  readonly clock: () => Date;
  /** The host-actions port (spec 063): its targets say which hosts can be patched. Optional. */
  readonly actions?: Pick<HostActionsPort, "targets" | "refresh">;
}

/** The inventory name of a `vm:<vmid>` or `node:<name>` entity; null when it is not there. */
export const hostNameOf = (
  entity: string,
  inventory: Pick<InventoryService, "snapshot">,
): string | null => {
  const at = entity.indexOf(":");
  const kind = entity.slice(0, at);
  const rest = entity.slice(at + 1);
  const snap = inventory.snapshot();
  if (kind === "vm") return snap.vms.find((v) => String(v.ref.vmid) === rest)?.name ?? null;
  if (kind === "node") return snap.nodes.find((n) => n.name === rest)?.name ?? null;
  return null;
};

interface Loaded {
  readonly facts: HostFacts | null;
  readonly lastAttempt: HygieneAttempt | null;
}

const loadOf = (records: readonly HostFactsRecord[]): Loaded => {
  const latestGood = records.find((r) => r.facts !== null);
  const last = records[0];
  return {
    facts: latestGood?.facts ?? null,
    lastAttempt: last ? { at: last.at, error: last.error } : null,
  };
};

export const createHygieneService = (opts: HygieneServiceOptions): HygieneService => {
  const records = createHostFactsStore(opts.store);

  const patchable = (entity: string): { patchable: boolean } | Record<string, never> =>
    opts.actions ? { patchable: opts.actions.targets().some((t) => t.entity === entity) } : {};

  const viewOf = async (entity: string): Promise<HygieneEntityView> => {
    const { facts, lastAttempt } = loadOf(await records.recent(entity));
    return {
      configured: true,
      entity,
      name: hostNameOf(entity, opts.inventory),
      state: deriveHygieneState(facts, opts.clock()),
      facts,
      lastAttempt,
      ...patchable(entity),
    };
  };

  const rowOf = (v: HygieneEntityView): HygieneRow => ({
    entity: v.entity,
    name: v.name,
    state: v.state,
    collectedAt: v.facts?.collectedAt ?? null,
    updates: v.facts?.updates
      ? { pending: v.facts.updates.pending, security: v.facts.updates.security }
      : null,
    reboot: v.facts?.reboot ?? null,
    accounts: v.facts?.accounts ? v.facts.accounts.length : null,
    keys: v.facts?.keys ? v.facts.keys.length : null,
    lastAttempt: v.lastAttempt,
    ...(v.patchable !== undefined ? { patchable: v.patchable } : {}),
  });

  const keyTable = (views: readonly HygieneEntityView[]): HygieneKeyRow[] => {
    const byPrint = new Map<string, HygieneKeyRow & { hosts: HygieneKeyRow["hosts"][number][] }>();
    for (const v of views) {
      for (const key of v.facts?.keys ?? []) {
        let row = byPrint.get(key.fingerprint);
        if (!row) {
          row = {
            fingerprint: key.fingerprint,
            type: key.type,
            comment: key.comment,
            hostCount: 0,
            hosts: [],
          };
          byPrint.set(key.fingerprint, row);
        }
        row.hosts.push({ entity: v.entity, name: v.name, accounts: [...key.accounts].sort() });
        row.hostCount = row.hosts.length;
      }
    }
    return [...byPrint.values()].sort(
      (a, b) => b.hostCount - a.hostCount || a.fingerprint.localeCompare(b.fingerprint),
    );
  };

  return {
    async entity(key) {
      if (!HOST_ENTITY_PATTERN.test(key)) {
        throw new GateError(
          "hygiene.bad_entity",
          "That is not a host entity (vm:<vmid> or node:<name>).",
        );
      }
      await opts.actions?.refresh?.();
      return viewOf(key);
    },
    async report() {
      await opts.port.refresh?.();
      await opts.actions?.refresh?.();
      const entities = [...new Set(opts.port.targets().map((t) => t.entity))].sort();
      const views = await Promise.all(entities.map(viewOf));
      const rows = views
        .map(rowOf)
        .sort(
          (a, b) =>
            HYGIENE_STATES.indexOf(a.state) - HYGIENE_STATES.indexOf(b.state) ||
            (a.name ?? a.entity).localeCompare(b.name ?? b.entity) ||
            a.entity.localeCompare(b.entity),
        );
      return { configured: true, rows, keys: keyTable(views) };
    },
  };
};
