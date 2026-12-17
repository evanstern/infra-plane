// Host side of the guest agent protocol (spec 187 D3). Every value is base64, one line each, so
// newlines, quotes and non-UTF-8 bytes survive. The request goes to the VMM's vsock socket after
// the `CONNECT <port>` line; the reply starts with Firecracker's `OK <port>` line.
import { PortError, SANDBOX_FILE_MAX, SANDBOX_STREAM_MAX } from "@infra-plane/core";
import { AGENT_PORT } from "./vm-config.js";

const b64 = (v: string | Uint8Array): string => Buffer.from(v).toString("base64");

export const connectLine = (): string => `CONNECT ${AGENT_PORT}\n`;

export interface ExecRequest {
  readonly timeoutSec: number;
  /** Absolute guest path, or undefined for the agent's own directory. */
  readonly cwd?: string | undefined;
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly stdin?: string | undefined;
}

export const encodePing = (): string => "PING\n";
export const encodeGet = (path: string): string => `GET ${b64(path)}\n`;
export const encodePut = (path: string, mode: number, bytes: Uint8Array): string =>
  `PUT ${b64(path)} ${mode.toString(8)} ${b64(bytes)}\n`;
export const encodeExec = (r: ExecRequest): string => {
  const env = Object.entries(r.env);
  return [
    `EXEC ${r.timeoutSec} ${r.cwd === undefined ? "-" : b64(r.cwd)} ${r.argv.length}`,
    ...r.argv.map((a) => b64(a)),
    `ENV ${env.length}`,
    ...env.map(([k, v]) => `${k}=${b64(v)}`),
    `STDIN ${b64(r.stdin ?? "")}`,
  ]
    .join("\n")
    .concat("\n");
};

const bad = (what: string): PortError =>
  new PortError("Unreachable", `the guest agent's reply was not understood (${what})`);

/** The lines of the reply after Firecracker's `OK <port>` line; null when the VMM refused. */
export const replyLines = (stdout: string): string[] | null => {
  const lines = stdout.split("\n");
  const first = lines.shift() ?? "";
  if (!/^OK \d+$/.test(first.trim())) return null;
  return lines.filter((l) => l !== "");
};

const decode = (v: string): Buffer => {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(v)) throw bad("not base64");
  return Buffer.from(v, "base64");
};

const take = (lines: string[], word: string): string => {
  const l = lines.shift();
  if (l === undefined || !(l === word || l.startsWith(`${word} `))) throw bad(`expected ${word}`);
  return l.slice(word.length + 1);
};

/** An `ERR <msg-b64>` line as an error message, or null when the line is not one. */
export const agentError = (line: string | undefined): string | null =>
  line?.startsWith("ERR") ? decode(line.slice(4).trim()).toString("utf8") : null;

export interface ExecReply {
  readonly exitCode: number;
  readonly timedOut: boolean;
  readonly stdout: string;
  readonly stderr: string;
  readonly truncated: boolean;
}

const capped = (bytes: Buffer): { text: string; cut: boolean } =>
  bytes.length > SANDBOX_STREAM_MAX
    ? { text: bytes.subarray(0, SANDBOX_STREAM_MAX).toString("utf8"), cut: true }
    : { text: bytes.toString("utf8"), cut: false };

export const decodeExec = (lines: string[]): ExecReply => {
  const err = agentError(lines[0]);
  if (err !== null) throw new PortError("Invalid", `the guest agent refused the command: ${err}`);
  const m = /^(-?\d+) ([01])$/.exec(take(lines, "EXIT"));
  if (!m) throw bad("EXIT");
  const out = capped(decode(take(lines, "STDOUT")));
  const errs = capped(decode(take(lines, "STDERR")));
  return {
    exitCode: Number(m[1]),
    timedOut: m[2] === "1",
    stdout: out.text,
    stderr: errs.text,
    truncated: out.cut || errs.cut,
  };
};

/** The bytes of a `FILE` reply; `NotFound` for a missing file, `Invalid` above the file cap. */
export const decodeFile = (lines: string[]): Uint8Array => {
  const err = agentError(lines[0]);
  if (err !== null) {
    throw new PortError(
      /not found/.test(err) ? "NotFound" : "Invalid",
      `the file could not be read: ${err}`,
    );
  }
  const bytes = decode(take(lines, "FILE"));
  if (bytes.length > SANDBOX_FILE_MAX) throw new PortError("Invalid", "the file is too large");
  return new Uint8Array(bytes);
};

export const decodePut = (lines: string[]): void => {
  const err = agentError(lines[0]);
  if (err !== null) throw new PortError("Invalid", `the file could not be put: ${err}`);
  if (lines[0] !== "OK") throw bad("PUT");
};

export const isReady = (lines: string[]): boolean => lines[0] === "READY";
