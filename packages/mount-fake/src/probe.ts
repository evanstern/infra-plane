// In-memory mount probe (ADR-0032): serves the contract suite, the tests of the layers above and
// the demo stack. Control methods change it out of band, like an incident would.
import {
  isSafeMountPoint,
  type MountProbeCapabilities,
  type MountProbePort,
  type MountRequest,
  type MountState,
  PortError,
  type ProbedMount,
} from "@infra-plane/core";

export interface FakeMountSeed {
  readonly mountPoint: string;
  readonly source: string | null;
  readonly fstype?: string | null;
  /** The state the probe reports; `read-only` is derived from `actualMode` and need not be set. */
  readonly state: MountState;
  /** How the mount is mounted. Default `rw`. A `ro` mount probes `read-only` when declared `rw`. */
  readonly actualMode?: "rw" | "ro";
  readonly latencyMs?: number | null;
}

export interface FakeMountProbeSeed {
  /** The probe name from configuration. */
  readonly name: string;
  readonly kind?: string;
  /** Mounts by host. A host that is not a key is one the probe cannot reach. */
  readonly hosts: Readonly<Record<string, readonly FakeMountSeed[]>>;
  /** `capabilities().remount`. Default true. */
  readonly canRemount?: boolean;
  readonly clock?: () => Date;
}

/** What a remount does: heal the mount, fail, or return without changing anything. */
export type RemountOutcome = "heals" | "fails" | "no-effect";

export interface FakeMountProbe extends MountProbePort {
  setState(host: string, mountPoint: string, state: MountState): void;
  setActualMode(host: string, mountPoint: string, mode: "rw" | "ro"): void;
  setHostUnreachable(host: string, on: boolean): void;
  setRemountOutcome(outcome: RemountOutcome): void;
  /** Every remount asked for, in order. */
  readonly remounts: readonly { readonly host: string; readonly mountPoint: string }[];
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

export const createFakeMountProbe = (seed: FakeMountProbeSeed): FakeMountProbe => {
  const clock = seed.clock ?? (() => new Date());
  const caps: Mutable<MountProbeCapabilities> = { remount: seed.canRemount ?? true };
  const hosts = new Map<string, Map<string, Mutable<FakeMountSeed>>>();
  for (const [host, mounts] of Object.entries(seed.hosts)) {
    hosts.set(host, new Map(mounts.map((m) => [m.mountPoint, { ...m }])));
  }
  const down = new Set<string>();
  let outcome: RemountOutcome = "heals";
  const remounts: { host: string; mountPoint: string }[] = [];

  const mount = (host: string, mountPoint: string) => {
    const m = hosts.get(host)?.get(mountPoint);
    if (!m) throw new PortError("Invalid", `no mount ${mountPoint} on ${host} in ${seed.name}`);
    return m;
  };
  const reachable = (host: string): boolean => hosts.has(host) && !down.has(host);
  const gate = (deadline: Date): void => {
    if (deadline.getTime() <= clock().getTime())
      throw new PortError("Unreachable", `${seed.name} read past its deadline`);
  };

  return {
    name: seed.name,
    kind: seed.kind ?? "fake",
    capabilities: () => ({ ...caps }),
    async probe(host, requests: readonly MountRequest[], deadline) {
      for (const r of requests) {
        if (!isSafeMountPoint(r.mountPoint))
          throw new PortError("Invalid", "a mount point is an absolute path of safe characters");
      }
      gate(deadline);
      const at = clock();
      const table = hosts.get(host);
      return requests.map((r): ProbedMount => {
        const base = { mountPoint: r.mountPoint, at };
        if (!table || down.has(host))
          return { ...base, source: null, fstype: null, state: "unreachable", latencyMs: null };
        const m = table.get(r.mountPoint);
        if (!m) return { ...base, source: null, fstype: null, state: "missing", latencyMs: null };
        let state = m.state;
        if (state === "ok" && r.mode === "rw" && (m.actualMode ?? "rw") === "ro")
          state = "read-only";
        return {
          ...base,
          source: m.source,
          fstype: m.fstype ?? null,
          state,
          latencyMs: state === "ok" || state === "read-only" ? (m.latencyMs ?? 3) : null,
        };
      });
    },
    async remount(host, mountPoint, deadline) {
      if (!caps.remount) throw new PortError("Unsupported", `${seed.name} does not remount`);
      if (!isSafeMountPoint(mountPoint))
        throw new PortError("Invalid", "a mount point is an absolute path of safe characters");
      gate(deadline);
      if (!reachable(host)) throw new PortError("Unreachable", `${host} cannot be reached`);
      const m = mount(host, mountPoint);
      remounts.push({ host, mountPoint });
      if (outcome === "fails")
        throw new PortError("Unreachable", `remount of ${mountPoint} on ${host} failed`);
      if (outcome === "heals") m.state = "ok";
    },
    setState(host, mountPoint, state) {
      mount(host, mountPoint).state = state;
    },
    setActualMode(host, mountPoint, mode) {
      mount(host, mountPoint).actualMode = mode;
    },
    setHostUnreachable(host, on) {
      if (!hosts.has(host)) throw new PortError("Invalid", `no host ${host} in ${seed.name}`);
      if (on) down.add(host);
      else down.delete(host);
    },
    setRemountOutcome(o) {
      outcome = o;
    },
    remounts,
  };
};
