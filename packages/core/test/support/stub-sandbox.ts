// A scripted SandboxPort for core tests (core cannot import an adapter package).
import { PortError } from "../../src/ports/errors.js";
import type { SandboxExecResult, SandboxPort, SandboxRef } from "../../src/ports/sandbox.js";

export interface StubSandbox extends SandboxPort {
  readonly live: Set<string>;
  /** What exec returns, by argv[0]; default exit 0 with no output. */
  answers: Record<string, Partial<SandboxExecResult>>;
  readonly files: Map<string, Uint8Array>;
  readonly execs: { argv: readonly string[]; cwd?: string; env?: Record<string, string> }[];
  /** Decides an exec from the files put so far (by path); wins over `answers`. */
  onExec?: (
    argv: readonly string[],
    files: ReadonlyMap<string, string>,
  ) => Partial<SandboxExecResult> | undefined;
  failClose: boolean;
  failOpen: boolean;
  plant(): SandboxRef;
}

export const createStubSandbox = (): StubSandbox => {
  const live = new Set<string>();
  const files = new Map<string, Uint8Array>();
  const execs: StubSandbox["execs"] = [];
  let seq = 0;
  const stub: StubSandbox = {
    kind: "stub",
    live,
    files,
    execs,
    answers: {},
    failClose: false,
    failOpen: false,
    capabilities: () => ({
      network: "none",
      maxCpu: 8,
      maxMemoryMb: 8192,
      maxDiskMb: 32768,
      images: [],
    }),
    async open(spec) {
      if (stub.failOpen) throw new PortError("Unreachable", "node unreachable");
      seq += 1;
      const id = `sb-${seq}`;
      live.add(id);
      return {
        id,
        kind: "stub",
        image: spec.image,
        openedAt: "2026-12-17T10:00:00.000Z",
        limits: { cpu: spec.cpu, memoryMb: spec.memoryMb, diskMb: spec.diskMb },
      };
    },
    async exec(sb, argv, o) {
      if (!live.has(sb.id)) throw new PortError("NotFound", "no sandbox");
      execs.push({
        argv,
        ...(o.cwd === undefined ? {} : { cwd: o.cwd }),
        ...(o.env === undefined ? {} : { env: { ...o.env } }),
      });
      return {
        exitCode: 0,
        stdout: "",
        stderr: "",
        timedOut: false,
        truncated: false,
        ...stub.answers[argv[0] ?? ""],
        ...stub.onExec?.(
          argv,
          new Map(
            [...files].map(([k, v]) => [k.slice(k.indexOf(":") + 1), new TextDecoder().decode(v)]),
          ),
        ),
      };
    },
    async putFile(sb, path, bytes) {
      if (!live.has(sb.id)) throw new PortError("NotFound", "no sandbox");
      files.set(`${sb.id}:${path}`, bytes);
    },
    async getFile(sb, path) {
      const f = files.get(`${sb.id}:${path}`);
      if (!f) throw new PortError("NotFound", "no file");
      return f;
    },
    async close(sb) {
      if (stub.failClose) throw new PortError("Unreachable", "could not close");
      live.delete(sb.id);
    },
    async listLeftovers() {
      return [...live].map((id) => ({ id, kind: "stub" }));
    },
    plant() {
      seq += 1;
      const id = `sb-${seq}`;
      live.add(id);
      return { id, kind: "stub" };
    },
  };
  return stub;
};
