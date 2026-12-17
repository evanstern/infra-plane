// Firecracker microVM sandbox adapter (ADR-0136, spec 187). A sandbox is one microVM with its own
// kernel, no network device, a throwaway copy of a prepared root filesystem (read-only) and a
// scratch disk mounted at `/work`. Every host command is an argv list handed to a
// `SandboxHostRunner`; commands inside the guest go through the guest agent over vsock (see
// protocol.ts). Safety rules, enforced on every operation:
//  - the VM has no network interface; limits above the adapter's are refused;
//  - every id the adapter acts on has the shape it generates, so it never names another directory;
//  - paths are confined to `/work`; a command that outlives its timeout is stopped by the agent,
//    and one that hangs the agent gets the VM killed.
import { randomBytes } from "node:crypto";
import {
  isPortError,
  PortError,
  SANDBOX_FILE_MAX,
  SANDBOX_STREAM_MAX,
  type Sandbox,
  type SandboxCapabilities,
  type SandboxExecOptions,
  type SandboxExecResult,
  type SandboxHostRunner,
  type SandboxPort,
  type SandboxRef,
  type SandboxSpec,
} from "@infra-plane/core";
import {
  connectLine,
  decodeExec,
  decodeFile,
  decodePut,
  encodeExec,
  encodeGet,
  encodePing,
  encodePut,
  isReady,
  replyLines,
} from "./protocol.js";
import { checkFirecrackerHost, type HostFacts } from "./startup.js";
import {
  buildVmConfig,
  FIRECRACKER_DOC,
  FIRECRACKER_KIND,
  layoutOf,
  MARKER_FILE,
  type SandboxLayout,
} from "./vm-config.js";

export const WORKDIR = "/work";

export interface FirecrackerSandboxOptions {
  readonly bin?: string;
  readonly jailerBin?: string;
  readonly useJailer?: boolean;
  /** The jailer's unprivileged ids; required with the jailer. */
  readonly uid?: number;
  readonly gid?: number;
  readonly kernel: string;
  readonly rootfs: string;
  readonly workdir: string;
  readonly imageName?: string;
  readonly host: SandboxHostRunner;
  readonly maxCpu?: number;
  readonly maxMemoryMb?: number;
  readonly maxDiskMb?: number;
  readonly clock?: () => Date;
  /** The id generator (tests). Must yield `ip-` and 12 lower-case hex digits. */
  readonly newId?: () => string;
  /** Waits between readiness probes and while a VM stops (tests pass a no-op). */
  readonly sleep?: (ms: number) => Promise<void>;
}

export interface FirecrackerSandboxPort extends SandboxPort {
  startupCheck(): Promise<void>;
  detail(): string;
}

const ID_SHAPE = /^ip-[0-9a-f]{12}$/;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const PATH_SHAPE = /^\/[A-Za-z0-9._/+-]{1,200}$/;
const NUL = String.fromCharCode(0);
const READY_TRIES = 20;
const READY_WAIT_MS = 500;

/** A path inside `/work`, without `..`, as a normalized absolute path. */
const confined = (path: string): string => {
  if (!path.startsWith("/") || path.includes(NUL)) {
    throw new PortError("Invalid", "a sandbox path must be absolute");
  }
  const parts = path.split("/").filter((p) => p !== "" && p !== ".");
  if (parts.includes("..")) throw new PortError("Invalid", "a sandbox path may not hold `..`");
  const norm = `/${parts.join("/")}`;
  if (norm !== WORKDIR && !norm.startsWith(`${WORKDIR}/`)) {
    throw new PortError("Forbidden", `a sandbox path must be inside ${WORKDIR}`);
  }
  return norm;
};

/** Sh writes its stdin to the file named by its first argument: a constant script, no caller input. */
const WRITE_FILE = 'cat > "$1"';
/** Starts a command detached and prints its pid. */
const DETACH = 'nohup "$@" >/dev/null 2>&1 </dev/null & echo $!';

export const createFirecrackerSandbox = (
  opts: FirecrackerSandboxOptions,
): FirecrackerSandboxPort => {
  const { host } = opts;
  const bin = opts.bin ?? "firecracker";
  const jailerBin = opts.jailerBin ?? "jailer";
  const useJailer = opts.useJailer ?? true;
  const imageName = opts.imageName ?? "firecracker-base";
  const clock = opts.clock ?? (() => new Date());
  const newId = opts.newId ?? (() => `ip-${randomBytes(6).toString("hex")}`);
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  if (
    !PATH_SHAPE.test(opts.workdir) ||
    !PATH_SHAPE.test(opts.kernel) ||
    !PATH_SHAPE.test(opts.rootfs)
  ) {
    throw new PortError(
      "Invalid",
      `a configured path is not a plain absolute path; see ${FIRECRACKER_DOC}`,
    );
  }
  if (useJailer && (opts.uid === undefined || opts.gid === undefined || opts.uid === 0)) {
    throw new PortError(
      "Invalid",
      `the jailer needs unprivileged IP_SANDBOX_FC_UID and IP_SANDBOX_FC_GID; see ${FIRECRACKER_DOC}`,
    );
  }
  const caps: SandboxCapabilities = {
    network: "none",
    maxCpu: opts.maxCpu ?? 4,
    maxMemoryMb: opts.maxMemoryMb ?? 4096,
    maxDiskMb: opts.maxDiskMb ?? 16_384,
    images: [imageName],
  };
  let facts: HostFacts | null = null;
  /** Sandboxes whose agent hung: the VM was killed and only close may follow. */
  const killed = new Set<string>();

  const run = (
    argv: readonly string[],
    o: { stdin?: string; timeoutSec?: number; maxOutputBytes?: number } = {},
  ) =>
    host.run(argv, {
      ...(o.stdin === undefined ? {} : { stdin: o.stdin }),
      timeoutSec: o.timeoutSec ?? 60,
      maxOutputBytes: o.maxOutputBytes ?? 4096,
    });

  const layout = (id: string): SandboxLayout =>
    layoutOf({ workdir: opts.workdir, id, kernel: opts.kernel, bin, useJailer });

  const known = (ref: SandboxRef): string => {
    if (ref.kind !== FIRECRACKER_KIND || !ID_SHAPE.test(ref.id)) {
      throw new PortError("Forbidden", "that sandbox is not one this adapter opened");
    }
    return ref.id;
  };

  const live = (id: string): void => {
    if (killed.has(id)) {
      throw new PortError("Conflict", "the sandbox's agent hung and it is being closed");
    }
  };

  const step = async (
    what: string,
    argv: readonly string[],
    o: { stdin?: string; timeoutSec?: number } = {},
  ): Promise<string> => {
    const r = await run(argv, o);
    if (r.exitCode !== 0 || r.timedOut) {
      throw new PortError(
        "Unreachable",
        `${what} failed (exit ${r.exitCode}); see ${FIRECRACKER_DOC}`,
      );
    }
    return r.stdout;
  };

  const writeFile = (path: string, content: string) =>
    step("writing a sandbox file", ["sh", "-c", WRITE_FILE, "sh", path], { stdin: content });

  /** One request to the guest agent. Returns the reply lines, or null when it did not answer. */
  const agent = async (
    id: string,
    request: string,
    o: { timeoutSec: number; maxOutputBytes: number },
  ): Promise<{ lines: string[] | null; timedOut: boolean }> => {
    const { hostUds } = layout(id);
    const r = await run(["socat", "-t", String(o.timeoutSec), "-", `UNIX-CONNECT:${hostUds}`], {
      stdin: `${connectLine()}${request}`,
      timeoutSec: o.timeoutSec + 5,
      maxOutputBytes: o.maxOutputBytes,
    });
    if (r.timedOut) return { lines: null, timedOut: true };
    if (r.truncated) throw new PortError("Invalid", "the guest's reply was too large");
    return { lines: r.exitCode === 0 ? replyLines(r.stdout) : null, timedOut: false };
  };

  /** A request that must be answered; a silent agent is NotFound for an unknown sandbox. */
  const ask = async (
    id: string,
    request: string,
    o: { timeoutSec: number; maxOutputBytes: number },
  ): Promise<string[]> => {
    const a = await agent(id, request, o);
    if (a.timedOut) {
      killed.add(id);
      await stopVm(id).catch(() => undefined);
      throw new PortError("Unreachable", "the guest agent did not answer in time");
    }
    if (a.lines === null) {
      const m = await run(["test", "-f", layout(id).marker]);
      if (m.exitCode !== 0) throw new PortError("NotFound", "that sandbox is not running");
      throw new PortError("Unreachable", "the guest agent did not answer");
    }
    return a.lines;
  };

  const stopVm = async (id: string): Promise<void> => {
    const l = layout(id);
    const rec = await run(["cat", l.pidRecord]);
    const pid = rec.exitCode === 0 ? rec.stdout.trim() : "";
    if (/^\d+$/.test(pid) && Number(pid) > 1) {
      await run(["kill", "-TERM", pid]);
      let alive = true;
      for (let i = 0; i < 10 && alive; i++) {
        alive = (await run(["kill", "-0", pid])).exitCode === 0;
        if (alive) await sleep(500);
      }
      if (alive) await run(["kill", "-KILL", pid]);
    }
  };

  const destroy = async (id: string): Promise<void> => {
    await stopVm(id);
    const r = await run(["rm", "-rf", layout(id).dir]);
    if (r.exitCode !== 0) {
      throw new PortError(
        "Unreachable",
        `the sandbox directory could not be removed (exit ${r.exitCode})`,
      );
    }
    killed.delete(id);
  };

  const waitReady = async (id: string): Promise<void> => {
    for (let i = 0; i < READY_TRIES; i++) {
      const a = await agent(id, encodePing(), { timeoutSec: 2, maxOutputBytes: 256 }).catch(
        () => null,
      );
      if (a?.lines && isReady(a.lines)) return;
      await sleep(READY_WAIT_MS);
    }
    throw new PortError(
      "Unreachable",
      `the guest agent did not answer within 10 seconds; see ${FIRECRACKER_DOC}`,
    );
  };

  const port: FirecrackerSandboxPort = {
    kind: FIRECRACKER_KIND,
    capabilities: () => caps,

    async open(spec: SandboxSpec): Promise<Sandbox> {
      if (!caps.images.includes(spec.image)) {
        throw new PortError("Invalid", "that image is not on the allowed list");
      }
      if (spec.network !== "none") {
        throw new PortError("Invalid", "this adapter cannot give a network");
      }
      if (
        spec.cpu > caps.maxCpu ||
        spec.memoryMb > caps.maxMemoryMb ||
        spec.diskMb > caps.maxDiskMb
      ) {
        throw new PortError("Invalid", "the sandbox limits are above what the adapter allows");
      }
      const id = newId();
      if (!ID_SHAPE.test(id)) throw new PortError("Invalid", "the sandbox id is not valid");
      const l = layout(id);
      try {
        await step("making the sandbox directory", ["mkdir", "-p", l.root]);
        await writeFile(l.marker, "1\n");
        await step("copying the root filesystem", [
          "cp",
          "--reflink=auto",
          opts.rootfs,
          l.hostRootfs,
        ]);
        if (useJailer) {
          await step("copying the kernel", ["cp", "--reflink=auto", opts.kernel, l.hostKernel]);
        }
        await step("sizing the scratch disk", ["truncate", "-s", `${spec.diskMb}M`, l.hostScratch]);
        await step("formatting the scratch disk", ["mkfs.ext4", "-q", l.hostScratch], {
          timeoutSec: 120,
        });
        await writeFile(
          l.hostConfig,
          buildVmConfig({
            kernelPath: l.vmKernel,
            rootfsPath: l.vmRootfs,
            scratchPath: l.vmScratch,
            udsPath: l.vmUds,
            cpu: spec.cpu,
            memoryMb: spec.memoryMb,
          }),
        );
        let pid: string;
        if (useJailer) {
          await step("handing the files to the jailer's user", [
            "chown",
            "-R",
            `${opts.uid}:${opts.gid}`,
            l.root,
          ]);
          await step("starting the jailer", [
            jailerBin,
            "--id",
            id,
            "--exec-file",
            bin,
            "--uid",
            String(opts.uid),
            "--gid",
            String(opts.gid),
            "--chroot-base-dir",
            l.chrootBase,
            "--daemonize",
            "--",
            "--no-api",
            "--config-file",
            l.vmConfig,
          ]);
          pid = (await step("reading the VMM's pid", ["cat", l.jailerPidFile])).trim();
        } else {
          pid = (
            await step("starting firecracker", [
              "sh",
              "-c",
              DETACH,
              "sh",
              bin,
              "--no-api",
              "--config-file",
              l.vmConfig,
            ])
          ).trim();
        }
        if (!/^\d+$/.test(pid) || Number(pid) <= 1) {
          throw new PortError(
            "Unreachable",
            `the VMM's pid was not understood; see ${FIRECRACKER_DOC}`,
          );
        }
        await writeFile(l.pidRecord, `${pid}\n`);
        await waitReady(id);
      } catch (err) {
        await destroy(id).catch(() => undefined);
        throw err;
      }
      return {
        id,
        kind: FIRECRACKER_KIND,
        image: spec.image,
        openedAt: clock().toISOString(),
        limits: { cpu: spec.cpu, memoryMb: spec.memoryMb, diskMb: spec.diskMb },
      };
    },

    async exec(sb, argv, o: SandboxExecOptions): Promise<SandboxExecResult> {
      const id = known(sb);
      live(id);
      if (argv.length === 0 || argv.some((a) => a.includes(NUL))) {
        throw new PortError("Invalid", "argv must be a non-empty list of strings");
      }
      for (const [k, v] of Object.entries(o.env ?? {})) {
        if (!ENV_NAME.test(k)) throw new PortError("Invalid", "an environment name is not valid");
        if (v.includes(NUL)) throw new PortError("Invalid", "an environment value is not valid");
      }
      if ((o.stdin ?? "").length > SANDBOX_FILE_MAX) {
        throw new PortError("Invalid", "the input is too large");
      }
      const cwd = o.cwd === undefined ? undefined : confined(o.cwd);
      const timeoutSec = Math.max(1, Math.ceil(o.timeoutSec));
      const lines = await ask(
        id,
        encodeExec({ timeoutSec, cwd, argv, env: o.env ?? {}, stdin: o.stdin }),
        {
          timeoutSec: timeoutSec + 10,
          maxOutputBytes: Math.ceil(((SANDBOX_STREAM_MAX + 1) * 2 * 4) / 3) + 4096,
        },
      );
      const r = decodeExec(lines);
      if (r.timedOut) {
        return { exitCode: -1, stdout: "", stderr: "", timedOut: true, truncated: false };
      }
      return r;
    },

    async putFile(sb, path, bytes, mode = 0o644) {
      const id = known(sb);
      live(id);
      const file = confined(path);
      if (file === WORKDIR) throw new PortError("Invalid", "a file needs a name inside /work");
      if (bytes.length > SANDBOX_FILE_MAX) throw new PortError("Invalid", "the file is too large");
      if (!Number.isInteger(mode) || mode < 0 || mode > 0o7777) {
        throw new PortError("Invalid", "the file mode is not valid");
      }
      decodePut(
        await ask(id, encodePut(file, mode, bytes), {
          timeoutSec: 30,
          maxOutputBytes: 1024,
        }),
      );
    },

    async getFile(sb, path) {
      const id = known(sb);
      live(id);
      const file = confined(path);
      return decodeFile(
        await ask(id, encodeGet(file), {
          timeoutSec: 30,
          maxOutputBytes: Math.ceil(((SANDBOX_FILE_MAX + 1) * 4) / 3) + 4096,
        }),
      );
    },

    async close(sb) {
      await destroy(known(sb));
    },

    async listLeftovers() {
      const r = await run(
        ["find", opts.workdir, "-mindepth", "2", "-maxdepth", "2", "-name", MARKER_FILE],
        { maxOutputBytes: 64 * 1024 },
      );
      if (r.exitCode !== 0) {
        throw new PortError("Unreachable", `listing sandboxes failed (exit ${r.exitCode})`);
      }
      return r.stdout
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l.startsWith(`${opts.workdir}/`) && l.endsWith(`/${MARKER_FILE}`))
        .map((l) => l.slice(opts.workdir.length + 1, -(MARKER_FILE.length + 1)))
        .filter((id) => ID_SHAPE.test(id))
        .map((id) => ({ id, kind: FIRECRACKER_KIND }));
    },

    async startupCheck() {
      try {
        facts = await checkFirecrackerHost({
          host,
          bin,
          jailerBin,
          useJailer,
          kernel: opts.kernel,
          rootfs: opts.rootfs,
          workdir: opts.workdir,
        });
      } catch (err) {
        if (isPortError(err) && !err.message.includes(FIRECRACKER_DOC)) {
          throw new PortError("Invalid", `${err.message}; see ${FIRECRACKER_DOC}`);
        }
        throw err;
      }
    },

    detail() {
      if (facts === null) return `firecracker, jailer ${useJailer ? "on" : "off"}, not checked yet`;
      return `firecracker ${facts.version}, jailer ${facts.jailer ? "on" : "off"}`;
    },
  };
  return port;
};
