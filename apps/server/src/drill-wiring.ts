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
  type DrillArchivePort,
  type DrillArchiveStore,
  type DrillGateOptions,
  type DrillService,
  type DrillTargetPort,
  type Gate,
  type HostAccessService,
  type JobKind,
  type RecordStorePort,
} from "@infra-plane/core";
import { createFakeArchiveDrill } from "@infra-plane/drill-archive-fake";
import { createArchiveSshDrillTarget } from "@infra-plane/drill-archive-ssh";
import { createFakeDrillTarget } from "@infra-plane/drill-fake";
import { createProxmoxDrillTarget } from "@infra-plane/drill-proxmox";
import { resolveIdentity } from "@infra-plane/host-ssh";
import { createPveClient } from "@infra-plane/hypervisor-proxmox";
import type { Config } from "./config.js";
import { createLocalArchiveStore } from "./drill-archive-store.js";
import { knownOf } from "./host-wiring.js";

export interface BuiltDrills {
  /** The VM adapter; null when only archive drills are configured (spec 082 D1). */
  readonly port: DrillTargetPort | null;
  /** The archive adapter, its store and size limit; null when IP_DRILL_ARCHIVE is unset. */
  readonly archive: {
    readonly port: DrillArchivePort;
    readonly store: DrillArchiveStore;
    readonly maxBytes: number;
  } | null;
  readonly service: DrillService;
  /** What the write gate's drill family is given. */
  gateOptions(backups: DrillGateOptions["backups"]): DrillGateOptions;
  /** Ids in the pool held by VMs that are not drill targets; empty for the fake. */
  poolConflicts(): Promise<number[]>;
  /** Resolves a check's `secret.env` reference at apply time; undefined when unset (spec 067 D4). */
  resolveSecret(name: string): string | undefined;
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
  /** An archive port to use in place of the configured one (tests). */
  readonly archivePort?: DrillArchivePort;
  /** The archive folder to read; default `IP_BACKUP_ARCHIVE_DIR`. */
  readonly archiveDir?: string;
  /** Host access, where the drill host's account comes from (IP_DRILL_ARCHIVE=ssh). */
  readonly hostAccess?: HostAccessService;
  /** Where secret references (`secret.env`) are read at apply time. Default the process environment. */
  readonly env?: Readonly<Record<string, string | undefined>>;
}

export const buildDrills = (config: Config, options: DrillWiringOptions): BuiltDrills | null => {
  const dc = config.drill;
  const ac = config.drillArchive;
  if (dc === null && ac === null && !options.port && !options.archivePort) return null;
  let port: DrillTargetPort | null = null;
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
  }
  // Checks that run in the guest need an adapter that can exec (spec 067 D8).
  if (port && !port.capabilities().exec) {
    for (const d of dc?.declarations ?? []) {
      if (d.checks.length > 0) {
        throw new Error(
          `IP_DRILLS_FILE: "${d.subject}": checks[0] (${d.checks[0]?.kind}): the ${port.kind} drill adapter cannot run commands in the guest; remove the checks or use an adapter with exec; see docs/restore-drills.md, "In-guest checks"`,
        );
      }
    }
  }
  let archive: BuiltDrills["archive"] = null;
  if (options.archivePort || ac) {
    const dir = options.archiveDir ?? config.backup.archiveDir;
    if (dir === null || dir === undefined) {
      throw new Error("IP_DRILL_ARCHIVE needs IP_BACKUP_ARCHIVE_DIR");
    }
    const store = createLocalArchiveStore(dir);
    let archivePort: DrillArchivePort;
    if (options.archivePort) {
      archivePort = options.archivePort;
    } else if (ac?.source === "ssh") {
      const hostAccess = options.hostAccess;
      if (!hostAccess) throw new Error("IP_DRILL_ARCHIVE=ssh needs host access (IP_HYGIENE)");
      archivePort = createArchiveSshDrillTarget({
        host: ac.host,
        base: ac.base,
        archives: store,
        clock: options.clock,
        hosts: async () =>
          (await hostAccess.targets()).flatMap((t) =>
            t.drill
              ? [
                  {
                    entity: t.entity,
                    address: t.address,
                    port: t.port,
                    user: t.drill.user,
                    privateKey: () =>
                      resolveIdentity(
                        hostAccess.readKey((t.drill as NonNullable<typeof t.drill>).keyRef),
                      ),
                    ...knownOf(t),
                  },
                ]
              : [],
          ),
      });
    } else {
      // The demo: any archive passes, so the demo's wiki and db archives drill without a host.
      archivePort = createFakeArchiveDrill({ fallback: "passes" });
    }
    archive = { port: archivePort, store, maxBytes: (ac?.maxGb ?? 50) * 1024 ** 3 };
  }
  const env = options.env ?? process.env;
  const service = createDrillService({
    store: options.store,
    ...(port ? { port } : {}),
    ...(archive ? { archive: { port: archive.port } } : {}),
    declarations: [...(dc?.declarations ?? []), ...(ac?.declarations ?? [])],
    clock: options.clock,
  });
  return {
    port,
    archive,
    service,
    poolConflicts,
    resolveSecret: (name) => env[name],
    gateOptions: (backups) => ({
      ...(port ? { port } : {}),
      ...(archive ? { archive } : {}),
      checksFor: (subject: string) => service.checksFor(subject),
      resolveSecret: (name: string) => env[name],
      backups,
    }),
    job: (deps) => createDrillProposeJob({ ...deps, drills: service }),
  };
};

/**
 * Start-up check (spec 082 D2): with IP_DRILL_ARCHIVE=ssh the drill host must be set up in host
 * access with a drill account. Refuses to start otherwise, naming the host and the docs section.
 */
export const assertArchiveHost = async (
  config: Config,
  hostAccess: HostAccessService | null,
): Promise<void> => {
  const ac = config.drillArchive;
  if (ac?.source !== "ssh") return;
  const docs = 'see docs/restore-drills.md, "Archive drills"';
  if (!hostAccess) {
    throw new Error(`IP_DRILL_ARCHIVE_HOST: host access is not configured (IP_HYGIENE); ${docs}`);
  }
  const t = (await hostAccess.targets()).find((x) => x.entity === ac.host);
  if (!t) {
    throw new Error(
      `IP_DRILL_ARCHIVE_HOST: host ${ac.host} is not set up (or is disabled) in host access; ${docs}`,
    );
  }
  if (!t.drill) {
    throw new Error(
      `IP_DRILL_ARCHIVE_HOST: host ${ac.host} has no drill account in host access (the "drill" key of the hosts file, or Settings); ${docs}`,
    );
  }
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
