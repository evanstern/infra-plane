// Workload-runtime port (ADR-0026, spec 044): what runs on a host, in neutral nouns. Docker is the
// first adapter; Podman and systemd are later ones. Adapters throw only PortError with codes
// Unreachable | NotFound | Forbidden | Conflict | Invalid | Unsupported. The only writes are
// restart and stop, and they reach the port only through the gate (ADR-0009).

export type WorkloadState = "running" | "stopped" | "restarting" | "paused" | "exited" | "unknown";
export type WorkloadHealth = "healthy" | "unhealthy" | "starting";

/** The stack of a workload outside any group. */
export const UNGROUPED_STACK = "ungrouped";

export interface RuntimeCapabilities {
  readonly stacks: boolean;
  readonly volumes: boolean;
  readonly networks: boolean;
  readonly health: boolean;
  readonly logs: boolean;
  readonly logsFollow: boolean;
  readonly restart: boolean;
  readonly stop: boolean;
}

export interface RuntimeStack {
  readonly host: string;
  readonly name: string;
  readonly workloadIds: readonly string[];
}

export interface Workload {
  readonly host: string;
  readonly stack: string;
  readonly id: string;
  readonly name: string;
  /**
   * The runtime-neutral name of the workload's definition (a Compose service name, a unit name),
   * so a running workload can be matched to a declared one (spec 056). Optional: null or absent
   * when the adapter cannot say.
   */
  readonly unit?: string | null;
  readonly image: { readonly ref: string; readonly digest: string | null } | null;
  readonly state: WorkloadState;
  readonly health: WorkloadHealth | null;
  readonly startedAt: Date | null;
  readonly restartCount: number | null;
  /**
   * The log size limit the runtime applies (spec 045): `maxBytes` null means logs grow without a
   * cap; the field itself null or absent means the runtime does not say. Optional so adapters
   * without log configuration need no change.
   */
  readonly logCap?: { readonly maxBytes: number | null } | null;
  readonly observedAt: Date;
}

export interface RuntimeVolume {
  readonly host: string;
  readonly name: string;
  readonly driver: string | null;
  readonly mounts: readonly { readonly workloadId: string; readonly path: string }[];
}

export interface RuntimeNetwork {
  readonly host: string;
  readonly name: string;
  readonly driver: string | null;
  readonly workloadIds: readonly string[];
}

export interface RuntimeLogLine {
  readonly at: Date | null;
  readonly workloadId: string;
  readonly stream: "stdout" | "stderr" | null;
  readonly text: string;
}

/** One workload's network identity (spec 129). */
export interface RuntimeAddress {
  readonly id: string;
  readonly mac: string | null;
  readonly ip: string | null;
}

export interface WorkloadRuntimePort {
  /** The host name from configuration. */
  readonly name: string;
  /** "docker" | "fake" | later "podman" | "systemd". */
  readonly kind: string;
  capabilities(): RuntimeCapabilities;
  /** True when the host answers; never throws. */
  ping(): Promise<boolean>;
  listWorkloads(): Promise<Workload[]>;
  /** Only when `capabilities().volumes`; otherwise throws Unsupported. */
  listVolumes(): Promise<RuntimeVolume[]>;
  /** Only when `capabilities().networks`; otherwise throws Unsupported. */
  listNetworks(): Promise<RuntimeNetwork[]>;
  /** Null when the workload does not exist. */
  getWorkload(id: string): Promise<Workload | null>;
  /** The last `tail` lines in order (oldest first), optionally only those at or after `since`. */
  logs(id: string, opts: { tail: number; since?: Date }): Promise<RuntimeLogLine[]>;
  /** Only when `capabilities().logsFollow`; ends when `signal` aborts. */
  followLogs(
    id: string,
    opts: { since?: Date; signal: AbortSignal },
  ): AsyncIterable<RuntimeLogLine>;
  /**
   * Optional (spec 129): the address and MAC of each workload where the runtime reports them. A
   * runtime that cannot says nothing by leaving the method out.
   */
  addresses?(): Promise<readonly RuntimeAddress[]>;
  restart(id: string, opts?: { timeoutSec?: number }): Promise<void>;
  stop(id: string, opts?: { timeoutSec?: number }): Promise<void>;
}
