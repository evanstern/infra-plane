// Restore-drill wiring (spec 049, ADR-0040): builds the DrillTargetPort the configuration names
// (the fake pool for the demo, or the Proxmox adapter over the hypervisor connection), the drill
// service over it and the declared checks, and the `drill.propose` job kind. Unset configuration
// builds nothing: the feature is absent (the route answers `configured: false`, `list_drills` and
// the plan actions are left out, no job kind is offered). With Proxmox, start-up asks the adapter
// for pool conflicts (VMs of someone else inside the id range) and refuses to start on any.
import { readFileSync } from "node:fs";
import type { BackupService } from "@infra-plane/core";
import {
  createDrillProposeJob,
  createDrillService,
  type DrillService,
  type DrillTargetPort,
  type Gate,
  type JobKind,
  type RecordStorePort,
} from "@infra-plane/core";
import { createFakeDrillTarget } from "@infra-plane/drill-fake";
import { createProxmoxDrillTarget } from "@infra-plane/drill-proxmox";
import { createPveClient } from "@infra-plane/hypervisor-proxmox";
import type { Config } from "./config.js";

export interface BuiltDrills {
  readonly port: DrillTargetPort;
  readonly service: DrillService;
  /** Ids in the pool held by VMs that are not drill targets; empty for the fake. */
  poolConflicts(): Promise<number[]>;
  /** The `drill.propose` job kind, over the gate and the backup state. */
  job(deps: {
    gate: Pick<Gate, "planChange" | "listPlans">;
    backups: Pick<BackupService, "state">;
  }): JobKind;
}

export interface DrillWiringOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  /** A port to use in place of the configured one (tests). */
  readonly port?: DrillTargetPort;
}

export const buildDrills = (config: Config, options: DrillWiringOptions): BuiltDrills | null => {
  const dc = config.drill;
  if (dc === null && !options.port) return null;
  let port: DrillTargetPort;
  let poolConflicts: () => Promise<number[]> = async () => [];
  if (options.port) {
    port = options.port;
  } else if (dc?.source === "fake") {
    // The demo VMs: 9001 passes, 9003 is missing a declared file; any other backup passes.
    port = createFakeDrillTarget({
      byVmid: { 9001: "passes", 9003: "missingFile" },
      fallback: "passes",
    });
  } else if (dc?.source === "proxmox") {
    const pve = config.hypervisor;
    if (pve.kind !== "proxmox") throw new Error("IP_DRILL=proxmox needs IP_HYPERVISOR=proxmox");
    const adapter = createProxmoxDrillTarget({
      client: createPveClient({
        baseUrl: pve.url,
        tokenId: pve.tokenId,
        tokenSecret: pve.tokenSecret,
        insecureTls: pve.insecureTls,
        ...(pve.caFile !== undefined ? { ca: readFileSync(pve.caFile, "utf8") } : {}),
      }),
      node: dc.node,
      storage: dc.storage,
      range: { from: dc.vmidRange.from, to: dc.vmidRange.to },
      ...(dc.pool !== null ? { pool: dc.pool } : {}),
      ...(dc.memoryMib !== null ? { memoryMib: dc.memoryMib } : {}),
      restoreTimeoutMs: dc.restoreTimeoutMin * 60_000,
    });
    port = adapter;
    poolConflicts = () => adapter.findPoolConflicts();
  } else {
    return null;
  }
  const service = createDrillService({
    store: options.store,
    port,
    declarations: dc?.declarations ?? [],
    clock: options.clock,
  });
  return {
    port,
    service,
    poolConflicts,
    job: (deps) => createDrillProposeJob({ ...deps, drills: service }),
  };
};

/** Start-up check: refuses to start when the drill pool holds a VM that is not a drill target. */
export const assertNoPoolConflicts = async (built: BuiltDrills | null): Promise<void> => {
  if (!built) return;
  const conflicts = await built.poolConflicts();
  if (conflicts.length > 0) {
    throw new Error(
      `IP_DRILL_VMID_RANGE: the drill VM id range holds VMs that are not drill targets (ids ${conflicts.join(", ")}); choose a range no other VM uses`,
    );
  }
};
