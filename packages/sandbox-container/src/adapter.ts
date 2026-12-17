// Container sandbox adapter with gVisor (ADR-0136, spec 186). A sandbox is one short-lived
// container run by `podman` or `docker` under an OCI runtime (`runsc` by default). Every command is
// an argv list handed to a `SandboxHostRunner` (local, or over host access); the adapter never
// builds a shell string from caller input. Safety rules, enforced on every operation:
//  - an image not on the allowed list is refused (`Invalid`), and nothing is pulled unless asked;
//  - a container has no network, a read-only root, no capabilities and a tmpfs `/work`;
//  - a runtime other than `runsc` is refused unless unsandboxed use is explicitly allowed;
//  - every id the adapter acts on must have the shape it generates, so it cannot name a container
//    that someone else started;
//  - paths are confined to `/work`; a command that times out has its container killed.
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
import { packTar, unpackTar } from "./tar.js";

export const CONTAINER_DOC = "docs/sandbox/container.md";
export const CONTAINER_KIND = "container";
export const WORKDIR = "/work";
/** The label that marks a container as one this app opened; the value is `1`. */
export const MARKER_LABEL = "infra-plane.sandbox";
export const ID_LABEL = "infra-plane.sandbox.id";

export type ContainerDialect = "podman" | "docker";

export interface ContainerSandboxOptions {
  /** `podman`, `docker` or a path to either. */
  readonly cli: string;
  readonly runtime?: string;
  readonly allowUnsandboxed?: boolean;
  /** The image references that may be opened. Required, not empty. */
  readonly images: readonly string[];
  readonly pull?: "never" | "missing";
  /** The keep-alive argv the container runs; default `sleep infinity`. */
  readonly keepalive?: readonly string[];
  /** Open a probe sandbox at start-up and check for gVisor. Default true. */
  readonly verify?: boolean;
  readonly host: SandboxHostRunner;
  readonly maxCpu?: number;
  readonly maxMemoryMb?: number;
  readonly maxDiskMb?: number;
  readonly clock?: () => Date;
  /** The id generator (tests). Must yield `ip-` and 12 lower-case hex digits. */
  readonly newId?: () => string;
}

export interface VerifyResult {
  readonly at: string;
  /** The probe ran and its `dmesg` shows gVisor. */
  readonly gvisor: boolean;
}

export interface ContainerSandboxPort extends SandboxPort {
  startupCheck(): Promise<void>;
  detail(): string;
  /** The last start-up verify result; null until one ran, or with verify off. */
  lastVerify(): VerifyResult | null;
}

const ID_SHAPE = /^ip-[0-9a-f]{12}$/;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const IMAGE = /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,255}$/;
const RUNTIME = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/;
const NUL = String.fromCharCode(0);
const NO_SUCH = /no such container|no container with name or id|no such object/i;

/** `podman` or `docker`, from the basename of the CLI. */
export const dialectOf = (cli: string): ContainerDialect =>
  /(^|\/)podman[^/]*$/.test(cli) ? "podman" : "docker";

const cap = (text: string): { text: string; cut: boolean } => {
  const bytes = Buffer.from(text, "utf8");
  if (bytes.length <= SANDBOX_STREAM_MAX) return { text, cut: false };
  return { text: bytes.subarray(0, SANDBOX_STREAM_MAX).toString("utf8"), cut: true };
};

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

export const createContainerSandbox = (opts: ContainerSandboxOptions): ContainerSandboxPort => {
  const { cli, host } = opts;
  const runtime = opts.runtime ?? "runsc";
  const allowUnsandboxed = opts.allowUnsandboxed ?? false;
  const pull = opts.pull ?? "never";
  const keepalive = opts.keepalive ?? ["sleep", "infinity"];
  const verify = opts.verify ?? true;
  const clock = opts.clock ?? (() => new Date());
  const newId = opts.newId ?? (() => `ip-${randomBytes(6).toString("hex")}`);
  const dialect = dialectOf(cli);
  if (cli === "" || cli.includes(NUL)) throw new PortError("Invalid", "the container CLI is empty");
  if (!RUNTIME.test(runtime)) throw new PortError("Invalid", "the runtime name is not valid");
  if (runtime !== "runsc" && !allowUnsandboxed) {
    throw new PortError(
      "Invalid",
      `the runtime ${runtime} is not gVisor; set IP_SANDBOX_CONTAINER_ALLOW_UNSANDBOXED=on to allow it; see ${CONTAINER_DOC}`,
    );
  }
  if (opts.images.length === 0 || opts.images.some((i) => !IMAGE.test(i))) {
    throw new PortError("Invalid", "the allowed image list is empty or has an invalid entry");
  }
  if (keepalive.length === 0 || keepalive.some((a) => a.includes(NUL))) {
    throw new PortError("Invalid", "the keep-alive command is not valid");
  }
  const caps: SandboxCapabilities = {
    network: "none",
    maxCpu: opts.maxCpu ?? 4,
    maxMemoryMb: opts.maxMemoryMb ?? 4096,
    maxDiskMb: opts.maxDiskMb ?? 16_384,
    images: [...opts.images],
  };
  const cliName = dialect;
  let verified: VerifyResult | null = null;
  /** Sandboxes whose command timed out: their container was killed and only close may follow. */
  const killed = new Set<string>();

  const run = (
    argv: readonly string[],
    o: { stdin?: string; timeoutSec?: number; maxOutputBytes?: number } = {},
  ) =>
    host.run(argv, {
      ...(o.stdin === undefined ? {} : { stdin: o.stdin }),
      timeoutSec: o.timeoutSec ?? 60,
      maxOutputBytes: o.maxOutputBytes ?? SANDBOX_STREAM_MAX * 2,
    });

  const known = (ref: SandboxRef): string => {
    if (ref.kind !== CONTAINER_KIND || !ID_SHAPE.test(ref.id)) {
      throw new PortError("Forbidden", "that sandbox is not one this adapter opened");
    }
    return ref.id;
  };

  const live = (id: string): void => {
    if (killed.has(id)) {
      throw new PortError("Conflict", "the sandbox's command timed out and it is being closed");
    }
  };

  const gone = (r: { exitCode: number; stderr: string }): boolean =>
    r.exitCode !== 0 && NO_SUCH.test(r.stderr);

  const remove = async (id: string): Promise<void> => {
    const r = await run([cli, "rm", "-f", id]);
    if (r.exitCode !== 0 && !gone(r)) {
      throw new PortError("Unreachable", `the container could not be removed (exit ${r.exitCode})`);
    }
    killed.delete(id);
  };

  const registered = async (): Promise<boolean | "unknown"> => {
    if (dialect === "docker") {
      const r = await run([cli, "info", "--format", "{{json .Runtimes}}"]);
      if (r.exitCode !== 0) {
        throw new PortError("Unreachable", `\`${cliName} info\` failed (exit ${r.exitCode})`);
      }
      try {
        const names = Object.keys(JSON.parse(r.stdout) as Record<string, unknown>);
        return names.includes(runtime);
      } catch {
        throw new PortError("Unreachable", `\`${cliName} info\` did not return runtimes`);
      }
    }
    const r = await run([cli, "info", "--format", "{{json .Host.OCIRuntime}}"]);
    if (r.exitCode !== 0) {
      throw new PortError("Unreachable", `\`${cliName} info\` failed (exit ${r.exitCode})`);
    }
    try {
      const rt = JSON.parse(r.stdout) as { name?: unknown; path?: unknown };
      // Podman reports only its default runtime; any other one is proved by the probe.
      return rt.name === runtime || rt.path === runtime ? true : "unknown";
    } catch {
      throw new PortError("Unreachable", `\`${cliName} info\` did not return the runtime`);
    }
  };

  const port: ContainerSandboxPort = {
    kind: CONTAINER_KIND,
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
      const argv = [
        cli,
        "run",
        "-d",
        "--name",
        id,
        "--pull",
        pull,
        "--runtime",
        runtime,
        "--network",
        "none",
        "--read-only",
        "--cap-drop",
        "ALL",
        "--security-opt",
        "no-new-privileges",
        "--pids-limit",
        "256",
        "--user",
        "65534:65534",
        "--cpus",
        String(spec.cpu),
        "--memory",
        `${spec.memoryMb}m`,
        "--tmpfs",
        `${WORKDIR}:rw,size=${spec.diskMb}m,mode=1777`,
        "--label",
        `${MARKER_LABEL}=1`,
        "--label",
        `${ID_LABEL}=${id}`,
        spec.image,
        ...keepalive,
      ];
      const r = await run(argv, { timeoutSec: 120 });
      if (r.exitCode !== 0) {
        await remove(id).catch(() => undefined);
        throw new PortError(
          "Unreachable",
          `the container could not be started (exit ${r.exitCode}); see ${CONTAINER_DOC}`,
        );
      }
      return {
        id,
        kind: CONTAINER_KIND,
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
      const cwd = o.cwd === undefined ? undefined : confined(o.cwd);
      const full = [
        cli,
        "exec",
        "-i",
        ...(cwd === undefined ? [] : ["-w", cwd]),
        ...Object.entries(o.env ?? {}).flatMap(([k, v]) => ["-e", `${k}=${v}`]),
        id,
        ...argv,
      ];
      const r = await run(full, {
        ...(o.stdin === undefined ? {} : { stdin: o.stdin }),
        timeoutSec: o.timeoutSec,
        maxOutputBytes: SANDBOX_STREAM_MAX + 1024,
      });
      if (r.timedOut) {
        // `exec` cannot stop the command it started, so the container goes: kill it and mark it.
        killed.add(id);
        await run([cli, "kill", id], { timeoutSec: 30 }).catch(() => undefined);
        return { exitCode: -1, stdout: "", stderr: "", timedOut: true, truncated: false };
      }
      if (gone(r)) throw new PortError("NotFound", "that sandbox is not running");
      const out = cap(r.stdout);
      const err = cap(r.stderr);
      return {
        exitCode: r.exitCode,
        stdout: out.text,
        stderr: err.text,
        timedOut: false,
        truncated: r.truncated || out.cut || err.cut,
      };
    },

    async putFile(sb, path, bytes, mode = 0o644) {
      const id = known(sb);
      live(id);
      const file = confined(path);
      if (file === WORKDIR) throw new PortError("Invalid", "a file needs a name inside /work");
      if (bytes.length > SANDBOX_FILE_MAX) throw new PortError("Invalid", "the file is too large");
      const at = file.lastIndexOf("/");
      const dir = at === 0 ? "/" : file.slice(0, at);
      const name = file.slice(at + 1);
      const tar = packTar(name, bytes, mode);
      if (dir !== WORKDIR) {
        const m = await run([cli, "exec", id, "mkdir", "-p", dir]);
        if (gone(m)) throw new PortError("NotFound", "that sandbox is not running");
        if (m.exitCode !== 0) throw new PortError("Invalid", "the folder could not be made");
      }
      const r = await run(
        ["/bin/sh", "-c", 'base64 -d | "$@"', "sh", cli, "cp", "-", `${id}:${dir}`],
        { stdin: tar.toString("base64") },
      );
      if (gone(r)) throw new PortError("NotFound", "that sandbox is not running");
      if (r.exitCode !== 0) throw new PortError("Invalid", "the file could not be put");
    },

    async getFile(sb, path) {
      const id = known(sb);
      live(id);
      const file = confined(path);
      const limit = SANDBOX_FILE_MAX + 8192;
      const r = await run(
        ["/bin/sh", "-c", '"$@" | base64', "sh", cli, "cp", `${id}:${file}`, "-"],
        {
          maxOutputBytes: Math.ceil(((limit * 4) / 3) * 1.04) + 64,
        },
      );
      if (gone(r)) throw new PortError("NotFound", "that sandbox is not running");
      if (r.truncated) throw new PortError("Invalid", "the file is too large");
      if (r.exitCode !== 0) throw new PortError("Invalid", "the file could not be read");
      const tar = Buffer.from(r.stdout.replace(/\s+/g, ""), "base64");
      if (tar.length === 0) throw new PortError("NotFound", `no file ${file}`);
      return unpackTar(tar, SANDBOX_FILE_MAX);
    },

    async close(sb) {
      await remove(known(sb));
    },

    async listLeftovers() {
      const r = await run([
        cli,
        "ps",
        "-a",
        "--filter",
        `label=${MARKER_LABEL}=1`,
        "--format",
        "{{.Names}}",
      ]);
      if (r.exitCode !== 0) {
        throw new PortError("Unreachable", `\`${cliName} ps\` failed (exit ${r.exitCode})`);
      }
      return r.stdout
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => ID_SHAPE.test(l))
        .map((id) => ({ id, kind: CONTAINER_KIND }));
    },

    async startupCheck() {
      const reg = await registered();
      if (reg === false || (reg === "unknown" && !verify)) {
        throw new PortError(
          "Invalid",
          `the runtime ${runtime} is not registered with ${cliName}${reg === "unknown" ? " (cannot be confirmed; turn IP_SANDBOX_CONTAINER_VERIFY on)" : ""}; see ${CONTAINER_DOC}`,
        );
      }
      if (!verify) return;
      const image = caps.images[0];
      if (image === undefined) return;
      let sb: Sandbox;
      try {
        sb = await port.open({
          image,
          cpu: 1,
          memoryMb: 256,
          diskMb: 64,
          network: "none",
          idleSec: 60,
          labels: { purpose: "verify" },
        });
      } catch (err) {
        if (isPortError(err)) {
          throw new PortError(
            "Invalid",
            `the verify probe could not start a container under ${runtime}; see ${CONTAINER_DOC}`,
          );
        }
        throw err;
      }
      try {
        const r = await port.exec(sb, ["dmesg"], { timeoutSec: 30 });
        const gvisor = r.exitCode === 0 && r.stdout.includes("gVisor");
        verified = { at: clock().toISOString(), gvisor };
        if (!gvisor && !allowUnsandboxed) {
          throw new PortError(
            "Invalid",
            `the verify probe did not show gVisor under ${runtime}; see ${CONTAINER_DOC}`,
          );
        }
      } finally {
        await port.close(sb).catch(() => undefined);
      }
    },

    detail() {
      const state = verified
        ? `verified ${verified.gvisor ? "gVisor" : "no gVisor"} at ${verified.at}`
        : verify
          ? "not verified yet"
          : "verify off";
      const note = runtime !== "runsc" ? " - no gVisor (unsandboxed allowed)" : "";
      return `${cliName}, ${runtime}, ${state}${note}`;
    },

    lastVerify: () => verified,
  };
  return port;
};
