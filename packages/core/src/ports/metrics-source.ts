// Metrics-source port (ADR-0027, spec 045): host and container load from a metrics monitor, in
// neutral nouns. Beszel is the first adapter; Prometheus is a later one. Read-only. Adapters throw
// only PortError with codes Unreachable | Forbidden | Invalid | Unsupported, and never put a
// credential in a message.

export type HostStatus = "up" | "down" | "paused" | "unknown";

export interface MetricsSourceCapabilities {
  /** `listContainers` is served; otherwise it throws Unsupported. */
  readonly containers: boolean;
}

export interface HostSample {
  /** The monitor's own id for the host. */
  readonly id: string;
  readonly name: string;
  /**
   * Spec 106 (ADR-0090): the entity the sample belongs to (`node:<name>`, `vm:<id>`) when the
   * source knows it. The health service then places the sample there and skips the placement rules.
   */
  readonly entity?: string;
  readonly status: HostStatus;
  /** Percentages are 0 to 100, or null when the monitor does not report them. */
  readonly cpuPct: number | null;
  readonly memPct: number | null;
  readonly diskPct: number | null;
  readonly at: Date;
}

export interface ContainerSample {
  /** The name of the host the container runs on, as in `HostSample.name`. */
  readonly host: string;
  readonly name: string;
  readonly cpuPct: number | null;
  readonly memBytes: number | null;
  readonly at: Date;
}

export interface MetricsSourcePort {
  /** The source name from configuration. */
  readonly name: string;
  /** "beszel" | "hypervisor" | "fake" | later others. */
  readonly kind: string;
  capabilities(): MetricsSourceCapabilities;
  /** A `deadline` already past throws Unreachable. */
  listHosts(deadline: Date): Promise<HostSample[]>;
  /** Only when `capabilities().containers`; otherwise throws Unsupported. */
  listContainers(deadline: Date): Promise<ContainerSample[]>;
}
