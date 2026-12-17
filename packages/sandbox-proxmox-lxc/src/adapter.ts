// Proxmox VE LXC sandbox adapter (ADR-0136, spec 181 D3). It clones an unprivileged container from
// a template, inside an id range set aside for sandboxes, through the same API client the
// hypervisor and drill adapters use. Commands and files go through the host-access SSH path to the
// node (`pct exec`, `pct push`, `pct pull`), passed as a list: the runner quotes each element, no
// string is ever composed from caller input here. Safety rules, enforced on every operation:
//  - an id outside the configured range is refused (PortError Forbidden);
//  - every operation but `open` also refuses a container that does not carry the sandbox tag;
//  - a clone gets no network device unless the spec names an allow-list and a bridge is set; the
//    allow-list is enforced by the container firewall with a default-drop outbound policy;
//  - a container that fails to be set up is destroyed again, never left behind.
import {
  isPortError,
  PortError,
  SANDBOX_FILE_MAX,
  SANDBOX_MARKER_LABEL,
  SANDBOX_STREAM_MAX,
  type Sandbox,
  type SandboxCapabilities,
  type SandboxExecOptions,
  type SandboxExecResult,
  type SandboxPort,
  type SandboxRef,
  type SandboxSpec,
} from "@infra-plane/core";
import { type PveClient, pveTaskStatus } from "@infra-plane/hypervisor-proxmox";

/** What one command on the node returned. A command that fails is a result, not an error. */
export interface HostRunResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  /** The runner's own deadline passed. */
  readonly timedOut: boolean;
  /** Either stream was cut at the runner's cap. */
  readonly truncated: boolean;
}

/**
 * Runs one program on the node, as a list, through host access. The runner quotes the elements for
 * the remote shell; the adapter never builds a command string. `stdin` is text (the adapter sends
 * base64 for files). Throws PortError (`Unreachable`) when the node cannot be reached.
 */
export interface SandboxHostRunner {
  run(
    argv: readonly string[],
    opts: { readonly stdin?: string; readonly timeoutSec: number; readonly maxOutputBytes: number },
  ): Promise<HostRunResult>;
}

export interface VmidRange {
  readonly from: number;
  readonly to: number;
}

export interface ProxmoxLxcSandboxOptions {
  readonly client: PveClient;
  readonly node: string;
  /** The vmid of the template container to clone; outside `range`. */
  readonly template: number;
  readonly range: VmidRange;
  /** The bridge an allow-listed sandbox gets. Unset: the adapter can only give `none`. */
  readonly bridge?: string;
  /** Storage for the clone; unset: the template's. */
  readonly storage?: string;
  readonly host: SandboxHostRunner;
  readonly maxCpu?: number;
  readonly maxMemoryMb?: number;
  readonly maxDiskMb?: number;
  readonly pollMs?: number;
  readonly taskTimeoutMs?: number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly now?: () => number;
  readonly clock?: () => Date;
}

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const TARGET = /^[A-Za-z0-9._:/-]{1,200}$/;
const NUL = String.fromCharCode(0);

const hasMarker = (tags: unknown): boolean =>
  typeof tags === "string" && tags.split(/[;,]/).some((t) => t.trim() === SANDBOX_MARKER_LABEL);

const NET_KEY = /^net\d+$/;

interface ResourceRow {
  type?: string;
  vmid?: number;
  tags?: string;
}

const defaultSleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const absolute = (path: string): string => {
  if (!path.startsWith("/") || path.includes(NUL) || path.split("/").includes("..")) {
    throw new PortError("Invalid", "a sandbox path must be absolute and hold no `..`");
  }
  return path;
};

const dirOf = (path: string): string => path.slice(0, Math.max(1, path.lastIndexOf("/")));

const cap = (text: string): { text: string; cut: boolean } => {
  const bytes = Buffer.from(text, "utf8");
  if (bytes.length <= SANDBOX_STREAM_MAX) return { text, cut: false };
  return { text: bytes.subarray(0, SANDBOX_STREAM_MAX).toString("utf8"), cut: true };
};

export const createProxmoxLxcSandbox = (opts: ProxmoxLxcSandboxOptions): SandboxPort => {
  const { client, node, range, template, host } = opts;
  if (!Number.isInteger(range.from) || !Number.isInteger(range.to) || range.from > range.to) {
    throw new PortError("Invalid", "the sandbox id range is not valid");
  }
  if (template >= range.from && template <= range.to) {
    throw new PortError("Invalid", "the template must be outside the sandbox id range");
  }
  const caps: SandboxCapabilities = {
    network: opts.bridge === undefined ? "none" : "allow-list",
    maxCpu: opts.maxCpu ?? 4,
    maxMemoryMb: opts.maxMemoryMb ?? 4096,
    maxDiskMb: opts.maxDiskMb ?? 16_384,
    images: [],
  };
  const pollMs = opts.pollMs ?? 1000;
  const taskTimeoutMs = opts.taskTimeoutMs ?? 10 * 60_000;
  const sleep = opts.sleep ?? defaultSleep;
  const now = opts.now ?? Date.now;
  const clock = opts.clock ?? (() => new Date());
  const lxc = (vmid: number): string => `/nodes/${encodeURIComponent(node)}/lxc/${vmid}`;
  let tmpSeq = 0;

  const poolId = (ref: SandboxRef): number => {
    const vmid = /^[1-9][0-9]*$/.test(ref.id) ? Number(ref.id) : Number.NaN;
    if (!Number.isInteger(vmid) || vmid < range.from || vmid > range.to) {
      throw new PortError("Forbidden", `sandbox ${ref.id} is outside the sandbox pool`);
    }
    return vmid;
  };

  const waitTask = async (upid: unknown, what: string): Promise<void> => {
    if (typeof upid !== "string" || !upid.startsWith("UPID:")) return;
    const stop = now() + taskTimeoutMs;
    for (;;) {
      const state = await pveTaskStatus(client, upid);
      if (state.status === "ok") return;
      if (state.status === "failed") {
        throw new PortError("Invalid", `${what} failed: ${state.exitMessage ?? "task failed"}`);
      }
      if (now() >= stop) throw new PortError("Unreachable", `${what} did not finish in time`);
      await sleep(pollMs);
    }
  };

  const configOf = async (vmid: number): Promise<Record<string, unknown>> =>
    ((await client.get(`${lxc(vmid)}/config`)) ?? {}) as Record<string, unknown>;

  /** The config of a sandbox container; refuses one without the marker. NotFound when gone. */
  const marked = async (ref: SandboxRef): Promise<number> => {
    const vmid = poolId(ref);
    const config = await configOf(vmid);
    if (!hasMarker(config.tags)) {
      throw new PortError("Forbidden", `container ${vmid} does not carry the sandbox marker`);
    }
    return vmid;
  };

  const resources = async (): Promise<ResourceRow[]> =>
    ((await client.get("/cluster/resources", { type: "vm" })) ?? []) as ResourceRow[];

  const destroy = async (vmid: number): Promise<void> => {
    try {
      const status = (await client.get(`${lxc(vmid)}/status/current`)) as {
        status?: string;
      } | null;
      if (status?.status !== "stopped") {
        await waitTask(await client.post(`${lxc(vmid)}/status/stop`), "stop");
      }
    } catch (err) {
      if (isPortError(err, "NotFound")) return;
      throw err;
    }
    await waitTask(
      await client.delete(lxc(vmid), { purge: 1, "destroy-unreferenced-disks": 1 }),
      "destroy",
    );
  };

  const onHost = async (
    argv: readonly string[],
    o: { stdin?: string; timeoutSec?: number; maxOutputBytes?: number } = {},
  ): Promise<HostRunResult> =>
    host.run(argv, {
      ...(o.stdin === undefined ? {} : { stdin: o.stdin }),
      timeoutSec: o.timeoutSec ?? 60,
      maxOutputBytes: o.maxOutputBytes ?? SANDBOX_STREAM_MAX * 2,
    });

  const must = async (what: string, argv: readonly string[], o?: Parameters<typeof onHost>[1]) => {
    const r = await onHost(argv, o);
    if (r.exitCode !== 0) {
      throw new PortError("Invalid", `${what} failed (exit ${r.exitCode})`);
    }
    return r;
  };

  return {
    kind: "proxmox-lxc",
    capabilities: () => caps,

    async open(spec: SandboxSpec): Promise<Sandbox> {
      if (
        spec.cpu > caps.maxCpu ||
        spec.memoryMb > caps.maxMemoryMb ||
        spec.diskMb > caps.maxDiskMb
      ) {
        throw new PortError("Invalid", "the sandbox limits are above what the adapter allows");
      }
      let allow: readonly string[] = [];
      if (spec.network !== "none") {
        if (opts.bridge === undefined) {
          throw new PortError("Invalid", "this adapter has no bridge, so it cannot give a network");
        }
        allow = spec.network.allow;
        for (const a of allow) {
          if (!TARGET.test(a)) throw new PortError("Invalid", "an allow-list entry is not valid");
        }
      }
      const used = new Set((await resources()).map((r) => r.vmid));
      let vmid: number | undefined;
      for (let id = range.from; id <= range.to; id++) {
        if (!used.has(id)) {
          vmid = id;
          break;
        }
      }
      if (vmid === undefined) throw new PortError("Conflict", "no free sandbox id");

      const upid = await client.post(`${lxc(template)}/clone`, {
        newid: vmid,
        full: 1,
        hostname: `ip-sandbox-${vmid}`,
        description: "infra-plane sandbox. Throwaway: safe to delete.",
        ...(opts.storage === undefined ? {} : { storage: opts.storage }),
      });
      try {
        await waitTask(upid, "clone");
        const config = await configOf(vmid);
        const nets = Object.keys(config).filter((k) => NET_KEY.test(k));
        const tags = [
          ...(typeof config.tags === "string" ? config.tags.split(/[;,]/).filter(Boolean) : []),
          SANDBOX_MARKER_LABEL,
        ].join(";");
        // The marker first, so a half-set-up container is still one this adapter may destroy.
        await client.post(`${lxc(vmid)}/config`, { tags });
        const form: Record<string, string | number | readonly string[]> = {
          cores: spec.cpu,
          memory: spec.memoryMb,
          swap: 0,
          unprivileged: 1,
          ...(nets.length > 0 ? { delete: nets.join(",") } : {}),
        };
        await waitTask(await client.post(`${lxc(vmid)}/config`, form), "configure");
        await waitTask(
          await client.put(`${lxc(vmid)}/resize`, { disk: "rootfs", size: `${spec.diskMb}M` }),
          "resize",
        );
        if (allow.length > 0) {
          await client.post(`${lxc(vmid)}/config`, {
            net0: `name=eth0,bridge=${opts.bridge},firewall=1,ip=dhcp`,
          });
          await client.put(`${lxc(vmid)}/firewall/options`, {
            enable: 1,
            policy_in: "DROP",
            policy_out: "DROP",
          });
          for (const dest of allow) {
            await client.post(`${lxc(vmid)}/firewall/rules`, {
              type: "out",
              action: "ACCEPT",
              dest,
              enable: 1,
            });
          }
        }
        await waitTask(await client.post(`${lxc(vmid)}/status/start`), "start");
      } catch (err) {
        await destroy(vmid).catch(() => undefined);
        throw err;
      }
      return {
        id: String(vmid),
        kind: "proxmox-lxc",
        image: spec.image,
        openedAt: clock().toISOString(),
        limits: { cpu: spec.cpu, memoryMb: spec.memoryMb, diskMb: spec.diskMb },
      };
    },

    async exec(sb, argv, o: SandboxExecOptions): Promise<SandboxExecResult> {
      const vmid = await marked(sb);
      if (argv.length === 0 || argv.some((a) => a.includes(NUL))) {
        throw new PortError("Invalid", "argv must be a non-empty list of strings");
      }
      for (const k of Object.keys(o.env ?? {})) {
        if (!ENV_NAME.test(k)) throw new PortError("Invalid", "an environment name is not valid");
      }
      const envArgs = Object.entries(o.env ?? {}).map(([k, v]) => `${k}=${v}`);
      // `timeout` bounds the command inside the container; the runner's deadline is the backstop.
      const inner = [
        "timeout",
        "-k",
        "2",
        String(o.timeoutSec),
        ...(envArgs.length > 0 ? ["env", ...envArgs] : []),
        ...argv,
      ];
      const wrapped =
        o.cwd === undefined
          ? inner
          : [
              "/bin/sh",
              "-c",
              'cd -- "$1" || exit 126; shift; exec "$@"',
              "sh",
              absolute(o.cwd),
              ...inner,
            ];
      const r = await onHost(["pct", "exec", String(vmid), "--", ...wrapped], {
        ...(o.stdin === undefined ? {} : { stdin: o.stdin }),
        timeoutSec: o.timeoutSec + 15,
        maxOutputBytes: SANDBOX_STREAM_MAX + 1024,
      });
      const timedOut = r.timedOut || r.exitCode === 124 || r.exitCode === 137;
      const out = cap(r.stdout);
      const err = cap(r.stderr);
      return {
        exitCode: timedOut ? -1 : r.exitCode,
        stdout: out.text,
        stderr: err.text,
        timedOut,
        truncated: r.truncated || out.cut || err.cut,
      };
    },

    async putFile(sb, path, bytes, mode = 0o644) {
      const vmid = await marked(sb);
      absolute(path);
      if (bytes.length > SANDBOX_FILE_MAX) throw new PortError("Invalid", "the file is too large");
      tmpSeq += 1;
      const tmp = `/tmp/ip-sandbox-${vmid}-${tmpSeq}`;
      try {
        await must("make the folder", [
          "pct",
          "exec",
          String(vmid),
          "--",
          "mkdir",
          "-p",
          dirOf(path),
        ]);
        await must("stage the file", ["/bin/sh", "-c", 'base64 -d > "$1"', "sh", tmp], {
          stdin: Buffer.from(bytes).toString("base64"),
        });
        await must("push the file", [
          "pct",
          "push",
          String(vmid),
          tmp,
          path,
          "--perms",
          mode.toString(8).padStart(4, "0"),
        ]);
      } finally {
        await onHost(["rm", "-f", tmp]).catch(() => undefined);
      }
    },

    async getFile(sb, path) {
      const vmid = await marked(sb);
      absolute(path);
      tmpSeq += 1;
      const tmp = `/tmp/ip-sandbox-${vmid}-${tmpSeq}`;
      try {
        const pulled = await onHost(["pct", "pull", String(vmid), path, tmp]);
        if (pulled.exitCode !== 0) throw new PortError("NotFound", `no file ${path}`);
        const r = await onHost(["base64", tmp], {
          maxOutputBytes: Math.ceil((SANDBOX_FILE_MAX * 4) / 3) + 16,
        });
        if (r.exitCode !== 0) throw new PortError("Invalid", "the file could not be read");
        if (r.truncated) throw new PortError("Invalid", "the file is too large");
        const bytes = Buffer.from(r.stdout, "base64");
        if (bytes.length > SANDBOX_FILE_MAX)
          throw new PortError("Invalid", "the file is too large");
        return new Uint8Array(bytes);
      } finally {
        await onHost(["rm", "-f", tmp]).catch(() => undefined);
      }
    },

    async close(sb) {
      const vmid = poolId(sb);
      try {
        await marked(sb);
      } catch (err) {
        if (isPortError(err, "NotFound")) return;
        throw err;
      }
      await destroy(vmid);
    },

    async listLeftovers() {
      return (await resources())
        .filter(
          (r): r is ResourceRow & { vmid: number } =>
            r.type === "lxc" &&
            typeof r.vmid === "number" &&
            r.vmid >= range.from &&
            r.vmid <= range.to &&
            hasMarker(r.tags),
        )
        .map((r) => ({ id: String(r.vmid), kind: "proxmox-lxc" }));
    },
  };
};
