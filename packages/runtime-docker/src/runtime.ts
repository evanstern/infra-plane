// Workload-runtime adapter over the Docker Engine HTTP API, reached through a read-limited relay
// (ADR-0026, research R2 to R5). A workload is a container; a stack is its Compose project.
// Calls only the allow-listed endpoints; throws only PortError.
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
import {
  createEngineClient,
  type EngineClient,
  type EngineTlsOptions,
  statusError,
} from "./client.js";
import { createLogDecoder } from "./frames.js";

export interface DockerRuntimeOptions {
  /** The host name from configuration. */
  readonly name: string;
  /** Origin of the relay (or an mTLS engine socket), for example "http://relay.example.internal:2375". */
  readonly baseUrl: string;
  /** Bearer token, already read from the environment variable the host's configuration names. */
  readonly token?: string;
  readonly tls?: EngineTlsOptions;
  /** Capabilities this host's relay does not offer; calls for them throw Unsupported. */
  readonly without?: readonly (keyof RuntimeCapabilities)[];
  readonly timeoutMs?: number;
  readonly clock?: () => Date;
}

export type DockerRuntime = WorkloadRuntimePort;

const COMPOSE_PROJECT = "com.docker.compose.project";
const COMPOSE_SERVICE = "com.docker.compose.service";
const INSPECT_CONCURRENCY = 8;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

interface EngineMount {
  Type?: string;
  Name?: string;
  Destination?: string;
}
interface EngineListEntry {
  Id: string;
  Mounts?: EngineMount[] | null;
  NetworkSettings?: { Networks?: Record<string, { NetworkID?: string }> | null } | null;
}
interface EngineInspect {
  Id: string;
  Name?: string;
  RestartCount?: number;
  Image?: string;
  State?: {
    Status?: string;
    StartedAt?: string;
    Health?: { Status?: string } | null;
  } | null;
  Config?: { Image?: string; Labels?: Record<string, string> | null; Tty?: boolean } | null;
  HostConfig?: {
    LogConfig?: { Type?: string; Config?: Record<string, string> | null } | null;
  } | null;
}

const SIZE_UNITS: Record<string, number> = { "": 1, k: 1e3, m: 1e6, g: 1e9, t: 1e12 };
/** The `local` driver rotates at 20 MB when no max-size is given. */
const LOCAL_DEFAULT_MAX_BYTES = 20_000_000;

/** Docker's log `max-size` ("10m", "500k", "1g", "1048576"): decimal units, as go-units parses it. */
const parseMaxSize = (raw: string | undefined): number | null => {
  if (!raw) return null;
  const m = /^\s*(\d+(?:\.\d+)?)\s*([kmgt]?)b?\s*$/i.exec(raw);
  if (!m) return null;
  const bytes = Math.round(Number(m[1]) * (SIZE_UNITS[(m[2] ?? "").toLowerCase()] ?? 1));
  return bytes > 0 ? bytes : null;
};

/** Null when the driver is not json-file or local, or the inspect carries no log config. */
const logCapOf = (c: EngineInspect): { maxBytes: number | null } | null => {
  const lc = c.HostConfig?.LogConfig;
  if (!lc) return null;
  const size = parseMaxSize(lc.Config?.["max-size"]);
  if (lc.Type === "json-file") return { maxBytes: size };
  if (lc.Type === "local") return { maxBytes: size ?? LOCAL_DEFAULT_MAX_BYTES };
  return null;
};

const STATES: Record<string, WorkloadState> = {
  running: "running",
  paused: "paused",
  restarting: "restarting",
  exited: "exited",
  created: "stopped",
  dead: "exited",
  removing: "unknown",
};
const HEALTHS: readonly string[] = ["healthy", "unhealthy", "starting"];

export const createDockerRuntime = (opts: DockerRuntimeOptions): DockerRuntime => {
  const name = opts.name;
  const clock = opts.clock ?? (() => new Date());
  const caps: { -readonly [K in keyof RuntimeCapabilities]: boolean } = {
    stacks: true,
    volumes: true,
    networks: true,
    health: true,
    logs: true,
    logsFollow: true,
    restart: true,
    stop: true,
  };
  for (const c of opts.without ?? []) caps[c] = false;
  const client: EngineClient = createEngineClient({
    baseUrl: opts.baseUrl,
    ...(opts.token !== undefined ? { token: opts.token } : {}),
    ...(opts.tls !== undefined ? { tls: opts.tls } : {}),
    ...(opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}),
  });

  const need = (cap: keyof RuntimeCapabilities): void => {
    if (!caps[cap]) throw new PortError("Unsupported", `${name} does not support ${cap}`);
  };
  const checkId = (id: string): string => {
    if (!ID_PATTERN.test(id)) throw new PortError("Invalid", "not a valid workload id");
    return id;
  };

  const json = async <T>(
    path: string,
    query?: Record<string, string | number>,
    forbiddenAs?: "Unsupported",
  ): Promise<T> => {
    const res = await client.request("GET", path, query);
    if (res.status < 200 || res.status >= 300) {
      throw statusError(res.status, res.body, forbiddenAs ? { forbiddenAs } : {});
    }
    try {
      return JSON.parse(res.body.toString("utf8")) as T;
    } catch {
      throw new PortError("Unreachable", "runtime host returned an unreadable response");
    }
  };

  const view = (c: EngineInspect, observedAt: Date): Workload => {
    const state = STATES[c.State?.Status ?? ""] ?? "unknown";
    const healthRaw = c.State?.Health?.Status;
    const started = c.State?.StartedAt;
    const startedAt =
      started &&
      !started.startsWith("0001-") &&
      (state === "running" || state === "restarting" || state === "paused")
        ? new Date(started)
        : null;
    const ref = c.Config?.Image ?? null;
    return {
      host: name,
      stack: caps.stacks
        ? (c.Config?.Labels?.[COMPOSE_PROJECT] ?? UNGROUPED_STACK)
        : UNGROUPED_STACK,
      id: c.Id,
      name: (c.Name ?? c.Id).replace(/^\//, ""),
      unit: c.Config?.Labels?.[COMPOSE_SERVICE] ?? null,
      image: ref === null ? null : { ref, digest: c.Image ?? null },
      state,
      health:
        caps.health && healthRaw && HEALTHS.includes(healthRaw)
          ? (healthRaw as WorkloadHealth)
          : null,
      startedAt: startedAt && !Number.isNaN(startedAt.getTime()) ? startedAt : null,
      restartCount: typeof c.RestartCount === "number" ? c.RestartCount : null,
      logCap: logCapOf(c),
      observedAt,
    };
  };

  const inspect = (id: string): Promise<EngineInspect> =>
    json<EngineInspect>(`/containers/${checkId(id)}/json`);

  const list = (): Promise<EngineListEntry[]> =>
    json<EngineListEntry[]>("/containers/json", { all: 1 });

  const write = async (
    id: string,
    verb: "restart" | "stop",
    timeoutSec?: number,
  ): Promise<void> => {
    const res = await client.request(
      "POST",
      `/containers/${checkId(id)}/${verb}`,
      timeoutSec === undefined ? undefined : { t: timeoutSec },
    );
    // 204 done; 304 already in that state (a stop of a stopped container).
    if (res.status === 204 || res.status === 304 || res.status === 200) return;
    throw statusError(res.status, res.body);
  };

  const readLogs = (c: EngineInspect, since: Date | undefined) => {
    const decoder = createLogDecoder({ tty: c.Config?.Tty === true, workloadId: c.Id });
    const keep = (lines: RuntimeLogLine[]): RuntimeLogLine[] =>
      since === undefined
        ? lines
        : lines.filter((l) => l.at === null || l.at.getTime() >= since.getTime());
    return { decoder, keep };
  };

  const runtime: DockerRuntime = {
    name,
    kind: "docker",
    capabilities: () => ({ ...caps }),

    async ping() {
      try {
        const res = await client.request("GET", "/_ping");
        return res.status === 200;
      } catch {
        return false;
      }
    },

    async listWorkloads() {
      const entries = await list();
      const observedAt = clock();
      const out: (Workload | null)[] = new Array(entries.length).fill(null);
      let next = 0;
      const worker = async (): Promise<void> => {
        for (;;) {
          const i = next++;
          const e = entries[i];
          if (!e) return;
          try {
            out[i] = view(await inspect(e.Id), observedAt);
          } catch (err) {
            // Removed between the list and the inspect: skip it.
            if (!(err instanceof PortError && err.code === "NotFound")) throw err;
          }
        }
      };
      await Promise.all(
        Array.from({ length: Math.min(INSPECT_CONCURRENCY, entries.length) }, worker),
      );
      return out.filter((w): w is Workload => w !== null);
    },

    async listVolumes() {
      need("volumes");
      const [vols, containers] = await Promise.all([
        json<{ Volumes?: { Name: string; Driver?: string }[] | null }>(
          "/volumes",
          undefined,
          "Unsupported",
        ),
        list(),
      ]);
      return (vols.Volumes ?? []).map(
        (v): RuntimeVolume => ({
          host: name,
          name: v.Name,
          driver: v.Driver ?? null,
          mounts: containers.flatMap((c) =>
            (c.Mounts ?? [])
              .filter((m) => m.Type === "volume" && m.Name === v.Name)
              .map((m) => ({ workloadId: c.Id, path: m.Destination ?? "" })),
          ),
        }),
      );
    },

    async listNetworks() {
      need("networks");
      const [nets, containers] = await Promise.all([
        json<{ Name: string; Id?: string; Driver?: string }[]>(
          "/networks",
          undefined,
          "Unsupported",
        ),
        list(),
      ]);
      return nets.map(
        (n): RuntimeNetwork => ({
          host: name,
          name: n.Name,
          driver: n.Driver ?? null,
          workloadIds: containers
            .filter((c) => {
              const joined = c.NetworkSettings?.Networks ?? {};
              return (
                n.Name in joined ||
                Object.values(joined).some((j) => n.Id !== undefined && j.NetworkID === n.Id)
              );
            })
            .map((c) => c.Id),
        }),
      );
    },

    async getWorkload(id) {
      try {
        return view(await inspect(id), clock());
      } catch (err) {
        if (err instanceof PortError && err.code === "NotFound") return null;
        throw err;
      }
    },

    async logs(id, o) {
      need("logs");
      const c = await inspect(id);
      const { decoder, keep } = readLogs(c, o.since);
      const res = await client.request("GET", `/containers/${checkId(id)}/logs`, {
        stdout: 1,
        stderr: 1,
        timestamps: 1,
        tail: Math.max(0, Math.floor(o.tail)),
        ...(o.since ? { since: (o.since.getTime() / 1000).toFixed(3) } : {}),
      });
      if (res.status !== 200) throw statusError(res.status, res.body);
      return keep([...decoder.push(res.body), ...decoder.end()]);
    },

    async *followLogs(id, o) {
      need("logsFollow");
      const c = await inspect(id);
      const { decoder, keep } = readLogs(c, o.since);
      if (o.signal.aborted) return;
      const chunks = await client.stream(
        `/containers/${checkId(id)}/logs`,
        {
          stdout: 1,
          stderr: 1,
          timestamps: 1,
          follow: 1,
          ...(o.since ? { since: (o.since.getTime() / 1000).toFixed(3) } : { tail: 0 }),
        },
        o.signal,
      );
      for await (const chunk of chunks) {
        for (const line of keep(decoder.push(chunk))) yield line;
      }
      if (!o.signal.aborted) for (const line of keep(decoder.end())) yield line;
    },

    async restart(id, o) {
      need("restart");
      await write(id, "restart", o?.timeoutSec);
    },

    async stop(id, o) {
      need("stop");
      await write(id, "stop", o?.timeoutSec);
    },
  };
  return runtime;
};
