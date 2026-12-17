// Sandbox port (ADR-0136, spec 181): throwaway, closed-by-default places to run untrusted checks,
// shaped like the drill-target port (ADR-0040): everything the adapter opens it can list again and
// close. No method takes a credential; `env` values are plain strings the caller supplies and are
// never secrets (the sandbox service refuses names that look like one). `argv` is always a list,
// never a shell string. Adapters throw PortError and never put a credential or a host string in a
// message. Output of one exec stream is capped at 64 KiB by the adapter.
import type { SandboxNetwork } from "@infra-plane/contracts";

export type { SandboxNetwork };

/** Each exec stream is cut at this many bytes (64 KiB) and `truncated` is set. */
export const SANDBOX_STREAM_MAX = 64 * 1024;
/** `getFile` refuses to return more than this many bytes (1 MiB). */
export const SANDBOX_FILE_MAX = 1024 * 1024;
/** The label every sandbox the app opens carries; the adapter finds leftovers by it. */
export const SANDBOX_MARKER_LABEL = "infra-plane-sandbox";

export interface SandboxCapabilities {
  /** `allow-list` only when the adapter can enforce one; `none` otherwise. */
  readonly network: "none" | "allow-list";
  readonly maxCpu: number;
  readonly maxMemoryMb: number;
  readonly maxDiskMb: number;
  /** Image names the adapter can open; empty means any name it can resolve. */
  readonly images: readonly string[];
}

export interface SandboxSpec {
  readonly image: string;
  readonly cpu: number;
  readonly memoryMb: number;
  readonly diskMb: number;
  readonly network: SandboxNetwork;
  /** The adapter's own idle hint; the app's reaper enforces it. */
  readonly idleSec: number;
  /** Free-form tags (purpose, plan); never a secret. */
  readonly labels: Readonly<Record<string, string>>;
}

export interface Sandbox {
  readonly id: string;
  readonly kind: string;
  readonly image: string;
  readonly openedAt: string;
  readonly limits: {
    readonly cpu: number;
    readonly memoryMb: number;
    readonly diskMb: number;
  };
}

/** What `listLeftovers` returns: enough to close it. */
export interface SandboxRef {
  readonly id: string;
  readonly kind: string;
}

export interface SandboxExecOptions {
  readonly cwd?: string;
  /** Plain strings, never secrets. */
  readonly env?: Readonly<Record<string, string>>;
  readonly timeoutSec: number;
  readonly stdin?: string;
}

export interface SandboxExecResult {
  /** The exit code; -1 when the command timed out. */
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
  /** Either stream was cut at the cap. */
  readonly truncated: boolean;
}

export interface SandboxPort {
  /** "fake" | "proxmox-lxc" | later others. */
  readonly kind: string;
  capabilities(): SandboxCapabilities;
  /**
   * Opens a sandbox. Throws `Invalid` for a spec above the adapter's capabilities (including a
   * network the adapter cannot give), `Conflict` when it has no room, `Unreachable` when it cannot
   * be reached.
   */
  open(spec: SandboxSpec): Promise<Sandbox>;
  /**
   * Runs one command, as a list. A command that fails or times out is a result, not an error.
   * Throws `NotFound` for a sandbox the adapter does not hold, `Forbidden` for one outside its pool.
   */
  exec(
    sb: SandboxRef,
    argv: readonly string[],
    opts: SandboxExecOptions,
  ): Promise<SandboxExecResult>;
  putFile(sb: SandboxRef, path: string, bytes: Uint8Array, mode?: number): Promise<void>;
  /** Throws `Invalid` for a file over `SANDBOX_FILE_MAX`, `NotFound` for a missing one. */
  getFile(sb: SandboxRef, path: string): Promise<Uint8Array>;
  /** Destroys the sandbox. One already gone is not an error. */
  close(sb: SandboxRef): Promise<void>;
  /** Everything this app opened that still exists, found by label or tag. */
  listLeftovers(): Promise<SandboxRef[]>;
  /**
   * Optional start-up check (spec 186 D6). Throws PortError with a message naming the adapter's
   * doc page when the adapter cannot give the isolation it promises; the app then refuses to start.
   */
  startupCheck?(): Promise<void>;
  /** Optional one-line status for Settings (for example the runtime and the last verify result). */
  detail?(): string | null;
}

/** What one command on the sandbox host returned. A command that fails is a result, not an error. */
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
 * Runs one program on the sandbox host, as a list, through host access. The runner quotes the elements for
 * the remote shell; the adapter never builds a command string. `stdin` is text (the adapter sends
 * base64 for files). Throws PortError (`Unreachable`) when the node cannot be reached.
 */
export interface SandboxHostRunner {
  run(
    argv: readonly string[],
    opts: { readonly stdin?: string; readonly timeoutSec: number; readonly maxOutputBytes: number },
  ): Promise<HostRunResult>;
}
