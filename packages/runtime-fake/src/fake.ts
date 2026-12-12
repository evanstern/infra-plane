// In-memory workload runtime (ADR-0026): serves the contract suite, the tests of the layers above
// and the demo stack. Control methods change it out of band, like a person on the host would.
import {
  PortError,
  type RuntimeCapabilities,
  type RuntimeLogLine,
  type RuntimeNetwork,
  type RuntimeVolume,
  UNGROUPED_STACK,
  type Workload,
  type WorkloadHealth,
  type WorkloadRuntimePort,
  type WorkloadState,
} from "@infra-plane/core";

export interface FakeWorkloadSeed {
  readonly id: string;
  readonly name: string;
  /** The name of the workload's definition, as a Compose service name would be (spec 056). */
  readonly unit?: string;
  readonly image?: { readonly ref: string; readonly digest?: string | null } | null;
  readonly state?: WorkloadState;
  readonly health?: WorkloadHealth | null;
  /** Minutes the workload has been up. Default 120. */
  readonly uptimeMinutes?: number;
  readonly restartCount?: number;
  /** The log cap the runtime reports (spec 045); omitted means the runtime does not say. */
  readonly logCap?: { readonly maxBytes: number | null } | null;
}

export interface FakeRuntimeSeed {
  /** The host name from configuration. */
  readonly name: string;
  readonly kind?: string;
  readonly stacks?: readonly {
    readonly name: string;
    readonly workloads: readonly FakeWorkloadSeed[];
  }[];
  /** Workloads with no stack. */
  readonly ungrouped?: readonly FakeWorkloadSeed[];
  readonly volumes?: readonly {
    readonly name: string;
    readonly driver?: string | null;
    readonly mounts: readonly { readonly workloadId: string; readonly path: string }[];
  }[];
  readonly networks?: readonly {
    readonly name: string;
    readonly driver?: string | null;
    readonly workloadIds: readonly string[];
  }[];
  /** Initial log texts per workload id, oldest first, one minute apart ending one minute ago. */
  readonly logs?: Readonly<Record<string, readonly string[]>>;
  /** Capabilities to start without. */
  readonly without?: readonly (keyof RuntimeCapabilities)[];
  readonly clock?: () => Date;
}

export interface FakeRuntime extends WorkloadRuntimePort {
  /** Out of band, like `docker stop` on the host: the workload becomes `exited`. */
  stopWorkload(id: string): void;
  startWorkload(id: string): void;
  changeImage(id: string, ref: string, digest?: string | null): void;
  /** Out of band: the log config changes (null: the runtime stops saying). */
  setLogCap(id: string, cap: { maxBytes: number | null } | null): void;
  setState(id: string, state: WorkloadState): void;
  /** Appends one log line and delivers it to followers. */
  emitLine(id: string, text: string, stream?: "stdout" | "stderr"): void;
  /** While on, every call throws Unreachable and `ping` is false. */
  setUnreachable(on: boolean): void;
  /** The adapter no longer declares the capability and its calls throw Unsupported. */
  dropCapability(capability: keyof RuntimeCapabilities): void;
}

interface Entry {
  id: string;
  name: string;
  unit: string | null;
  stack: string;
  image: { ref: string; digest: string | null } | null;
  state: WorkloadState;
  health: WorkloadHealth | null;
  startedAt: Date | null;
  restartCount: number;
  logCap: { maxBytes: number | null } | null | undefined;
  lines: RuntimeLogLine[];
}

const ALL_CAPABILITIES: RuntimeCapabilities = {
  stacks: true,
  volumes: true,
  networks: true,
  health: true,
  logs: true,
  logsFollow: true,
  restart: true,
  stop: true,
};

export const createFakeRuntime = (seed: FakeRuntimeSeed): FakeRuntime => {
  const clock = seed.clock ?? (() => new Date());
  const name = seed.name;
  const caps: { -readonly [K in keyof RuntimeCapabilities]: boolean } = { ...ALL_CAPABILITIES };
  for (const c of seed.without ?? []) caps[c] = false;
  let unreachable = false;
  const entries = new Map<string, Entry>();
  const followers = new Set<{ id: string; push(line: RuntimeLogLine): void }>();
  const now0 = clock();

  const add = (stack: string, w: FakeWorkloadSeed): void => {
    const state = w.state ?? "running";
    const texts = seed.logs?.[w.id] ?? [];
    entries.set(w.id, {
      id: w.id,
      name: w.name,
      unit: w.unit ?? null,
      stack,
      image: w.image ? { ref: w.image.ref, digest: w.image.digest ?? null } : null,
      state,
      health: w.health ?? null,
      startedAt:
        state === "running" || state === "restarting"
          ? new Date(now0.getTime() - (w.uptimeMinutes ?? 120) * 60_000)
          : null,
      restartCount: w.restartCount ?? 0,
      logCap: w.logCap === undefined ? undefined : w.logCap && { ...w.logCap },
      lines: texts.map((text, i) => ({
        at: new Date(now0.getTime() - (texts.length - i) * 60_000),
        workloadId: w.id,
        stream: i % 5 === 4 ? "stderr" : "stdout",
        text,
      })),
    });
  };
  for (const s of seed.stacks ?? []) for (const w of s.workloads) add(s.name, w);
  for (const w of seed.ungrouped ?? []) add(UNGROUPED_STACK, w);

  const reach = (): void => {
    if (unreachable) throw new PortError("Unreachable", `${name} cannot be reached`);
  };
  const need = (cap: keyof RuntimeCapabilities): void => {
    reach();
    if (!caps[cap]) throw new PortError("Unsupported", `${name} does not support ${cap}`);
  };
  const find = (id: string): Entry => {
    const e = entries.get(id);
    if (!e) throw new PortError("NotFound", `no workload ${id} on ${name}`);
    return e;
  };
  const view = (e: Entry): Workload => ({
    host: name,
    stack: caps.stacks ? e.stack : UNGROUPED_STACK,
    id: e.id,
    name: e.name,
    unit: e.unit,
    image: e.image ? { ...e.image } : null,
    state: e.state,
    health: caps.health ? e.health : null,
    startedAt: e.startedAt,
    restartCount: e.restartCount,
    ...(e.logCap === undefined ? {} : { logCap: e.logCap && { ...e.logCap } }),
    observedAt: clock(),
  });
  const log = (e: Entry, text: string, stream: "stdout" | "stderr" = "stdout"): void => {
    const line: RuntimeLogLine = { at: clock(), workloadId: e.id, stream, text };
    e.lines.push(line);
    for (const f of followers) if (f.id === e.id) f.push(line);
  };

  const runtime: FakeRuntime = {
    name,
    kind: seed.kind ?? "fake",
    capabilities: () => ({ ...caps }),
    async ping() {
      return !unreachable;
    },
    async listWorkloads() {
      reach();
      return [...entries.values()].map(view);
    },
    async listVolumes() {
      need("volumes");
      return (seed.volumes ?? []).map(
        (v): RuntimeVolume => ({
          host: name,
          name: v.name,
          driver: v.driver ?? "local",
          mounts: v.mounts.map((m) => ({ ...m })),
        }),
      );
    },
    async listNetworks() {
      need("networks");
      return (seed.networks ?? []).map(
        (n): RuntimeNetwork => ({
          host: name,
          name: n.name,
          driver: n.driver ?? "bridge",
          workloadIds: [...n.workloadIds],
        }),
      );
    },
    async getWorkload(id) {
      reach();
      const e = entries.get(id);
      return e ? view(e) : null;
    },
    async logs(id, opts) {
      need("logs");
      const e = find(id);
      const since = opts.since?.getTime();
      const lines = e.lines.filter((l) => since === undefined || (l.at?.getTime() ?? 0) >= since);
      return lines.slice(-Math.max(0, opts.tail)).map((l) => ({ ...l }));
    },
    async *followLogs(id, opts) {
      need("logsFollow");
      const e = find(id);
      const queue: RuntimeLogLine[] = [];
      let wake: (() => void) | null = null;
      const since = opts.since?.getTime();
      if (since !== undefined) {
        for (const l of e.lines) if ((l.at?.getTime() ?? 0) >= since) queue.push({ ...l });
      }
      const follower = {
        id,
        push(line: RuntimeLogLine) {
          queue.push({ ...line });
          wake?.();
        },
      };
      followers.add(follower);
      const onAbort = () => wake?.();
      opts.signal.addEventListener("abort", onAbort);
      try {
        while (!opts.signal.aborted) {
          const next = queue.shift();
          if (next) {
            yield next;
            continue;
          }
          await new Promise<void>((resolve) => {
            wake = resolve;
            if (opts.signal.aborted || queue.length > 0) resolve();
          });
          wake = null;
        }
      } finally {
        followers.delete(follower);
        opts.signal.removeEventListener("abort", onAbort);
      }
    },
    async restart(id) {
      need("restart");
      const e = find(id);
      e.state = "running";
      e.startedAt = clock();
      e.restartCount += 1;
      log(e, "restarted by infra-plane");
    },
    async stop(id) {
      need("stop");
      const e = find(id);
      e.state = "exited";
      e.startedAt = null;
      log(e, "stopped by infra-plane");
    },
    stopWorkload(id) {
      const e = find(id);
      e.state = "exited";
      e.startedAt = null;
    },
    startWorkload(id) {
      const e = find(id);
      e.state = "running";
      e.startedAt = clock();
    },
    changeImage(id, ref, digest = null) {
      find(id).image = { ref, digest };
    },
    setLogCap(id, cap) {
      find(id).logCap = cap && { ...cap };
    },
    setState(id, state) {
      find(id).state = state;
    },
    emitLine(id, text, stream = "stdout") {
      log(find(id), text, stream);
    },
    setUnreachable(on) {
      unreachable = on;
    },
    dropCapability(capability) {
      caps[capability] = false;
    },
  };
  return runtime;
};
