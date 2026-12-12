// SSH mount probe (ADR-0032, spec 060 R4): reads a client host's mounts over the system `ssh`
// client and, through the gate only, remounts one with a single narrow sudo rule. No npm
// dependency: the process is started through an injectable `spawn`, which tests replace so no
// connection is ever opened. Every failure leaves as a PortError or a per-mount `unreachable`
// result; a host's stderr never appears in a message.
import { spawn as nodeSpawn } from "node:child_process";
import {
  isSafeMountPoint,
  type MountProbeCapabilities,
  type MountProbePort,
  type MountRequest,
  type MountState,
  PortError,
  type ProbedMount,
} from "@infra-plane/core";

export interface SshSpawnResult {
  /** Null when the process was killed by the timeout or a signal. */
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
}

/** Runs `file args` and settles when it exits or `timeoutMs` passes (then it is killed). */
export type SshSpawn = (
  file: string,
  args: readonly string[],
  opts: { readonly timeoutMs: number },
) => Promise<SshSpawnResult>;

export interface SshMountProbeOptions {
  /** The probe name from configuration. */
  readonly name: string;
  /** The remote account. */
  readonly user: string;
  /** Path of the private key file; the key itself is never read here. */
  readonly keyFile: string;
  /** Path of the known-hosts file the host key is checked against. */
  readonly knownHostsFile: string;
  /** Default 5 (`ConnectTimeout`). */
  readonly connectTimeoutSec?: number;
  /** Default 5: the bound on one `stat`, after which a mount is stale. */
  readonly statTimeoutSec?: number;
  /** Default `/usr/local/sbin/infra-plane-remount`. */
  readonly remountScript?: string;
  /** Default true; false makes `capabilities().remount` false. */
  readonly remount?: boolean;
  /** Default `ssh`. */
  readonly sshBinary?: string;
  /** Default: starts the system `ssh`. Tests inject a simulated host. */
  readonly spawn?: SshSpawn;
}

/** The default spawn: the system ssh client, stdin closed, output capped at 1 MiB. */
export const defaultSshSpawn: SshSpawn = (file, args, { timeoutMs }) =>
  new Promise((resolve, reject) => {
    const MAX = 1_048_576;
    let child: ReturnType<typeof nodeSpawn>;
    try {
      child = nodeSpawn(file, [...args], { stdio: ["ignore", "pipe", "pipe"] });
    } catch (err) {
      return reject(err);
    }
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    child.stdout?.on("data", (c: Buffer) => {
      if (stdout.length < MAX) stdout += c.toString("utf8");
    });
    child.stderr?.on("data", (c: Buffer) => {
      if (stderr.length < MAX) stderr += c.toString("utf8");
    });
    child.once("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      resolve({ code: timedOut ? null : code, stdout, stderr, timedOut });
    });
  });

/** A host is a plain DNS name or address: no leading dash, no `@`, no shell character. */
const HOST_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

interface FsEntry {
  target?: unknown;
  source?: unknown;
  fstype?: unknown;
  options?: unknown;
  children?: unknown;
}

const flatten = (list: unknown, out: Map<string, FsEntry>): void => {
  if (!Array.isArray(list)) return;
  for (const raw of list) {
    if (raw === null || typeof raw !== "object") continue;
    const e = raw as FsEntry;
    if (typeof e.target === "string") out.set(e.target, e);
    flatten(e.children, out);
  }
};

const trimSlash = (p: string): string => (p.length > 1 ? p.replace(/\/+$/, "") : p);

const isReadOnly = (options: unknown): boolean =>
  typeof options === "string" && options.split(",").includes("ro");

export const createSshMountProbe = (opts: SshMountProbeOptions): MountProbePort => {
  const run = opts.spawn ?? defaultSshSpawn;
  const ssh = opts.sshBinary ?? "ssh";
  const connectSec = opts.connectTimeoutSec ?? 5;
  const statSec = opts.statTimeoutSec ?? 5;
  const script = opts.remountScript ?? "/usr/local/sbin/infra-plane-remount";
  const caps: MountProbeCapabilities = { remount: opts.remount ?? true };

  const checkHost = (host: string): void => {
    if (!HOST_RE.test(host)) throw new PortError("Invalid", "a host is a plain host name");
  };
  const checkMount = (mountPoint: string): void => {
    if (!isSafeMountPoint(mountPoint))
      throw new PortError("Invalid", "a mount point is an absolute path of safe characters");
  };
  const timeoutLeft = (deadline: Date): number => {
    const left = deadline.getTime() - Date.now();
    if (left <= 0) throw new PortError("Unreachable", `${opts.name} read past its deadline`);
    return left;
  };

  const sshArgs = (host: string, command: string): string[] => [
    "-o",
    "BatchMode=yes",
    "-o",
    "StrictHostKeyChecking=yes",
    "-o",
    `UserKnownHostsFile=${opts.knownHostsFile}`,
    "-o",
    `ConnectTimeout=${connectSec}`,
    "-i",
    opts.keyFile,
    `${opts.user}@${host}`,
    command,
  ];

  const exec = async (host: string, command: string, deadline: Date): Promise<SshSpawnResult> => {
    const timeoutMs = timeoutLeft(deadline);
    try {
      return await run(ssh, sshArgs(host, command), { timeoutMs });
    } catch {
      throw new PortError("Unreachable", `${opts.name} could not start the ssh client`);
    }
  };

  /** ssh's own failure: exit 255 or a kill. A refused key or host key is Forbidden, not silence. */
  const sshFailed = (r: SshSpawnResult): "unreachable" | "forbidden" | null => {
    if (r.timedOut || r.code === null) return "unreachable";
    if (r.code !== 255) return null;
    if (
      /permission denied|host key verification failed|host key for .* has changed/i.test(r.stderr)
    )
      return "forbidden";
    return "unreachable";
  };

  const probeCommand = (mounts: readonly MountRequest[]): string => {
    const parts = ["findmnt -J -o TARGET,SOURCE,FSTYPE,OPTIONS 2>/dev/null"];
    for (const m of mounts) {
      const mp = trimSlash(m.mountPoint);
      parts.push(
        `s=$(date +%s%N); timeout ${statSec} stat -f -c %T '${mp}' >/dev/null 2>&1; r=$?; echo "@@STAT ${mp} $r $((($(date +%s%N)-s)/1000000))"`,
      );
    }
    return parts.join("; ");
  };

  return {
    name: opts.name,
    kind: "ssh",
    capabilities: () => ({ ...caps }),
    async probe(host, mounts, deadline) {
      checkHost(host);
      for (const m of mounts) checkMount(m.mountPoint);
      timeoutLeft(deadline);
      if (mounts.length === 0) return [];
      const at = () => new Date();
      const allUnreachable = (): ProbedMount[] =>
        mounts.map((m) => ({
          mountPoint: m.mountPoint,
          source: null,
          fstype: null,
          state: "unreachable",
          latencyMs: null,
          at: at(),
        }));

      const r = await exec(host, probeCommand(mounts), deadline);
      const failed = sshFailed(r);
      if (failed === "unreachable") return allUnreachable();
      if (failed === "forbidden")
        throw new PortError("Forbidden", `${opts.name} was refused by ${host}`);

      const split = r.stdout.indexOf("@@STAT");
      const jsonText = (split === -1 ? r.stdout : r.stdout.slice(0, split)).trim();
      let tree: unknown;
      try {
        tree = JSON.parse(jsonText);
      } catch {
        throw new PortError("Invalid", `${host} did not answer findmnt`);
      }
      const table = new Map<string, FsEntry>();
      flatten((tree as { filesystems?: unknown } | null)?.filesystems, table);

      const stats = new Map<string, { rc: number; ms: number }>();
      for (const line of r.stdout.split("\n")) {
        const m = /^@@STAT (\S+) (\d+) (-?\d+)$/.exec(line.trim());
        if (m) stats.set(m[1] ?? "", { rc: Number(m[2]), ms: Math.max(0, Number(m[3])) });
      }

      const now = at();
      return mounts.map((req): ProbedMount => {
        const mp = trimSlash(req.mountPoint);
        const fs = table.get(mp);
        const base = { mountPoint: req.mountPoint, at: now };
        if (!fs) return { ...base, source: null, fstype: null, state: "missing", latencyMs: null };
        const source = typeof fs.source === "string" ? fs.source : null;
        const fstype = typeof fs.fstype === "string" ? fs.fstype : null;
        const stat = stats.get(mp);
        // No stat line means the script was cut short: the mount did not answer in time.
        if (!stat || stat.rc !== 0)
          return { ...base, source, fstype, state: "stale", latencyMs: null };
        const state: MountState = req.mode === "rw" && isReadOnly(fs.options) ? "read-only" : "ok";
        return { ...base, source, fstype, state, latencyMs: stat.ms };
      });
    },
    async remount(host, mountPoint, deadline) {
      if (!caps.remount) throw new PortError("Unsupported", `${opts.name} does not remount`);
      checkHost(host);
      checkMount(mountPoint);
      const r = await exec(host, `sudo -n ${script} '${trimSlash(mountPoint)}'`, deadline);
      const failed = sshFailed(r);
      if (failed === "forbidden")
        throw new PortError("Forbidden", `${opts.name} was refused by ${host}`);
      if (failed === "unreachable") throw new PortError("Unreachable", `${host} cannot be reached`);
      if (r.code === 0) return;
      if (/password is required|not allowed|may not run sudo/i.test(r.stderr))
        throw new PortError("Forbidden", `${host} does not allow the remount command`);
      throw new PortError(
        "Unreachable",
        `remount of ${trimSlash(mountPoint)} on ${host} failed (exit ${r.code})`,
      );
    },
  };
};
