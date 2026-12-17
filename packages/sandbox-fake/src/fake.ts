// Fake sandbox adapter (ADR-0136, spec 181): an in-memory file system and scripted commands, for
// tests and the demo. It never runs anything. A handler is keyed by argv[0] and sees the whole
// argv, the files put in the sandbox and the exec options, so a stand-in for `docker compose
// config` can inspect the file it was given.
import {
  PortError,
  SANDBOX_FILE_MAX,
  SANDBOX_STREAM_MAX,
  type Sandbox,
  type SandboxCapabilities,
  type SandboxExecOptions,
  type SandboxExecResult,
  type SandboxPort,
  type SandboxRef,
  type SandboxSpec,
} from "@infra-plane/core";

/** What a handler decides for one command. */
export type FakeExecAnswer =
  | { readonly exitCode: number; readonly stdout?: string; readonly stderr?: string }
  /** The command outlived its limit. */
  | { readonly timeout: true };

export interface FakeExecContext {
  readonly argv: readonly string[];
  readonly files: ReadonlyMap<string, Uint8Array>;
  readonly opts: SandboxExecOptions;
}

export type FakeExecHandler = (ctx: FakeExecContext) => FakeExecAnswer;

export interface FakeSandboxOptions {
  /** Handlers by argv[0]. A command with no handler exits 127 ("not found"). */
  readonly handlers?: Readonly<Record<string, FakeExecHandler>>;
  readonly capabilities?: Partial<SandboxCapabilities>;
  /** The most sandboxes that may be open at once. Default 4. */
  readonly room?: number;
  readonly clock?: () => Date;
  /** When true, `close` throws Unreachable (to test the reaper's error path). */
  readonly failClose?: boolean;
}

export interface FakeSandboxPort extends SandboxPort {
  /** Test control: make `close` fail or work again. */
  setFailClose(on: boolean): void;
  /** Test control: forget a sandbox's record without closing it (an untracked leftover). */
  readonly openIds: () => string[];
  /** Test control: create a sandbox the app has no record of. */
  plant(spec: SandboxSpec): Promise<Sandbox>;
}

const DEFAULT_CAPS: SandboxCapabilities = {
  network: "none",
  maxCpu: 4,
  maxMemoryMb: 4096,
  maxDiskMb: 16384,
  images: [],
};

/** Truncates to the stream cap by bytes. */
const cap = (text: string): { text: string; cut: boolean } => {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length <= SANDBOX_STREAM_MAX) return { text, cut: false };
  return { text: new TextDecoder().decode(bytes.slice(0, SANDBOX_STREAM_MAX)), cut: true };
};

/** A demo handler set: `docker compose config -q` and `terraform validate` stand-ins. */
export const demoHandlers = (): Record<string, FakeExecHandler> => ({
  docker: ({ argv, files, opts }) => {
    const path = `${opts.cwd ?? "/work"}/compose.yaml`;
    const bytes = files.get(path);
    if (argv[1] !== "compose" || bytes === undefined) {
      return { exitCode: 1, stderr: "no configuration file provided: not found" };
    }
    const text = new TextDecoder().decode(bytes);
    return /^\s*image:\s*$/m.test(text) || /\t/.test(text)
      ? { exitCode: 1, stderr: "services.web.image must be a string" }
      : { exitCode: 0, stdout: "" };
  },
  terraform: ({ argv }) =>
    argv[1] === "validate"
      ? { exitCode: 0, stdout: "Success! The configuration is valid.\n" }
      : { exitCode: 0, stdout: "" },
  true: () => ({ exitCode: 0 }),
});

export const createFakeSandbox = (opts: FakeSandboxOptions = {}): FakeSandboxPort => {
  const clock = opts.clock ?? (() => new Date());
  const caps: SandboxCapabilities = { ...DEFAULT_CAPS, ...opts.capabilities };
  const room = opts.room ?? 4;
  const handlers = opts.handlers ?? demoHandlers();
  let failClose = opts.failClose ?? false;
  let seq = 0;
  const live = new Map<string, { files: Map<string, Uint8Array>; spec: SandboxSpec }>();

  const need = (sb: SandboxRef): { files: Map<string, Uint8Array>; spec: SandboxSpec } => {
    const found = live.get(sb.id);
    if (!found) throw new PortError("NotFound", `no sandbox ${sb.id}`);
    return found;
  };

  const open = async (spec: SandboxSpec): Promise<Sandbox> => {
    if (
      spec.cpu > caps.maxCpu ||
      spec.memoryMb > caps.maxMemoryMb ||
      spec.diskMb > caps.maxDiskMb
    ) {
      throw new PortError("Invalid", "the sandbox limits are above what the adapter allows");
    }
    if (spec.network !== "none" && caps.network !== "allow-list") {
      throw new PortError("Invalid", "this adapter cannot give a sandbox a network");
    }
    if (caps.images.length > 0 && !caps.images.includes(spec.image)) {
      throw new PortError("Invalid", `the image ${spec.image} is not offered`);
    }
    if (live.size >= room) throw new PortError("Conflict", "no room for another sandbox");
    seq += 1;
    const id = `fake-sb-${seq}`;
    live.set(id, { files: new Map(), spec });
    return {
      id,
      kind: "fake",
      image: spec.image,
      openedAt: clock().toISOString(),
      limits: { cpu: spec.cpu, memoryMb: spec.memoryMb, diskMb: spec.diskMb },
    };
  };

  return {
    kind: "fake",
    capabilities: () => caps,
    open,
    async exec(sb, argv, o) {
      const s = need(sb);
      const handler = handlers[argv[0] ?? ""];
      if (!handler) {
        return {
          exitCode: 127,
          stdout: "",
          stderr: `${argv[0] ?? ""}: not found`,
          timedOut: false,
          truncated: false,
        };
      }
      const a = handler({ argv, files: s.files, opts: o });
      if ("timeout" in a) {
        return { exitCode: -1, stdout: "", stderr: "", timedOut: true, truncated: false };
      }
      const out = cap(a.stdout ?? "");
      const err = cap(a.stderr ?? "");
      const r: SandboxExecResult = {
        exitCode: a.exitCode,
        stdout: out.text,
        stderr: err.text,
        timedOut: false,
        truncated: out.cut || err.cut,
      };
      return r;
    },
    async putFile(sb, path, bytes) {
      need(sb).files.set(path, new Uint8Array(bytes));
    },
    async getFile(sb, path) {
      const bytes = need(sb).files.get(path);
      if (!bytes) throw new PortError("NotFound", `no file ${path}`);
      if (bytes.length > SANDBOX_FILE_MAX) throw new PortError("Invalid", "the file is too large");
      return new Uint8Array(bytes);
    },
    async close(sb) {
      if (failClose) throw new PortError("Unreachable", "the sandbox could not be closed");
      live.delete(sb.id);
    },
    async listLeftovers() {
      return [...live.keys()].map((id) => ({ id, kind: "fake" }));
    },
    setFailClose(on) {
      failClose = on;
    },
    openIds: () => [...live.keys()],
    plant: open,
  };
};
