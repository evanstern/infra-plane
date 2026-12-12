// The SSH host-facts adapter (ADR-0029). It runs exactly one thing on a host: the fixed collector
// (piped to `sh -s`, or, when the target says sudo, the installed copy under `sudo -n`). It uses a
// pure-JS client, checks the host key strictly against a known-hosts file, and never logs or
// returns a credential. The private key is resolved by the caller from an environment variable.
import { readFileSync } from "node:fs";
import {
  type HostFacts,
  HostFactsError,
  type HostFactsPort,
  type HostTarget,
  isHostFactsError,
} from "@infra-plane/core";
import { Client } from "ssh2";
import { COLLECTOR_PATH, COLLECTOR_SCRIPT } from "./collector.js";
import { mapSshError, type SshFailureState } from "./errors.js";
import { checkHostKey, type HostKeyStatus, type parseKnownHosts } from "./known-hosts.js";
import { parseCollectorOutput } from "./parse.js";
import {
  createTargetSource,
  type KeySource,
  KeyUnavailable,
  loadKnownHosts,
  resolvePrivateKey,
  type TargetProvider,
} from "./targets.js";

/** One host to collect from. `privateKey` is the key text, resolved from the target's identityEnv. */
export interface SshTargetConfig {
  readonly entity: string;
  readonly address: string;
  readonly port: number;
  readonly user: string;
  /** The key text, or a resolver read at each call (spec 064): a missing variable fails this host only. */
  readonly privateKey: KeySource;
  /** The known-hosts file (the hosts file's host) ... */
  readonly knownHostsPath?: string | undefined;
  /** ... or the lines themselves (an app host). Lines win when both are given. */
  readonly knownHosts?: readonly string[] | undefined;
  readonly sudo: boolean;
}

export interface ExecRequest {
  readonly address: string;
  readonly port: number;
  readonly user: string;
  readonly privateKey: string;
  /** The one command to run; always the fixed collector invocation. */
  readonly command: string;
  /**
   * Written to the command's standard input, then closed; null writes nothing. A byte stream (spec
   * 082: an archive copied to a drill host) is written chunk by chunk with back-pressure.
   */
  readonly stdin: string | AsyncIterable<Uint8Array> | null;
  readonly deadline: Date;
  /** Called with the host's public key blob; the connection proceeds only on "match". */
  readonly checkHostKey: (key: Buffer) => HostKeyStatus;
  /**
   * When set, each output stream keeps at most this many bytes and the rest is dropped (the result
   * says so) instead of failing the call; the command runs to its end. Spec 119: a runbook command.
   */
  readonly capOutputBytes?: number;
}

export interface ExecResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly code: number | null;
  /** True when `capOutputBytes` dropped output of either stream. */
  readonly truncated?: boolean;
}

/** Runs one command over SSH. Rejects only with HostFactsError. */
export type SshExec = (req: ExecRequest) => Promise<ExecResult>;

const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;

export const ssh2Exec: SshExec = (req) =>
  new Promise<ExecResult>((resolve, reject) => {
    const state: SshFailureState = { hostKey: null, timedOut: false };
    const remaining = req.deadline.getTime() - Date.now();
    if (remaining <= 0) {
      reject(new HostFactsError("timeout", "the collection did not finish before its deadline"));
      return;
    }
    const conn = new Client();
    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      conn.destroy();
      fn();
    };
    const timer = setTimeout(() => {
      state.timedOut = true;
      done(() => reject(mapSshError(null, state)));
    }, remaining);
    conn.on("error", (err) => done(() => reject(mapSshError(err, state))));
    conn.on("close", () => done(() => reject(mapSshError(null, state))));
    conn.on("ready", () => {
      conn.exec(req.command, (err, stream) => {
        if (err) return done(() => reject(mapSshError(err, state)));
        const out: Buffer[] = [];
        const errOut: Buffer[] = [];
        let size = 0;
        let dropped = false;
        const cap = req.capOutputBytes;
        const kept = new Map<Buffer[], number>();
        const take = (into: Buffer[]) => (chunk: Buffer) => {
          if (cap !== undefined) {
            const have = kept.get(into) ?? 0;
            const room = Math.max(0, cap - have);
            if (chunk.length > room) dropped = true;
            const piece = chunk.subarray(0, room);
            kept.set(into, have + piece.length);
            if (piece.length > 0) into.push(piece);
            return;
          }
          size += chunk.length;
          if (size > MAX_OUTPUT_BYTES) {
            done(() =>
              reject(new HostFactsError("unsupported", "the collector output was too large")),
            );
            return;
          }
          into.push(chunk);
        };
        stream.on("data", take(out));
        stream.stderr.on("data", take(errOut));
        stream.on("close", (code: number | null) =>
          done(() =>
            resolve({
              stdout: Buffer.concat(out).toString("utf8"),
              stderr: Buffer.concat(errOut).toString("utf8"),
              code,
              ...(dropped ? { truncated: true } : {}),
            }),
          ),
        );
        if (req.stdin === null) stream.end();
        else if (typeof req.stdin === "string") stream.end(req.stdin);
        else {
          const source = req.stdin;
          void (async () => {
            try {
              for await (const chunk of source) {
                if (settled) return;
                if (!stream.write(chunk)) {
                  await new Promise<void>((r) => stream.once("drain", () => r()));
                }
              }
              stream.end();
            } catch (err) {
              done(() => reject(mapSshError(err, state)));
            }
          })();
        }
      });
    });
    try {
      conn.connect({
        host: req.address,
        port: req.port,
        username: req.user,
        privateKey: req.privateKey,
        readyTimeout: remaining,
        // Only the key is offered: no agent, no password, no keyboard-interactive.
        tryKeyboard: false,
        hostVerifier: (key: Buffer | string, callback: (ok: boolean) => void) => {
          const blob = typeof key === "string" ? Buffer.from(key, "hex") : key;
          const status = req.checkHostKey(blob);
          if (status !== "match") state.hostKey = status;
          callback(status === "match");
        },
      });
    } catch (err) {
      done(() => reject(mapSshError(err, state)));
    }
  });

export interface SshHostFactsOptions {
  /** A fixed list, or a provider read at each call so a change applies without a restart. */
  readonly targets: TargetProvider<SshTargetConfig>;
  readonly clock?: () => Date;
  /** The SSH transport. Default: the ssh2 client. Tests inject recorded output. */
  readonly exec?: SshExec;
  /** Reads the known-hosts file. Default: UTF-8 from disk. */
  readonly readFile?: (path: string) => string;
}

const SUDO_REFUSED =
  /password is required|not allowed|may not run|not in the sudoers|no tty present/i;

export const createSshHostFacts = (opts: SshHostFactsOptions): HostFactsPort => {
  const clock = opts.clock ?? (() => new Date());
  const exec = opts.exec ?? ssh2Exec;
  const readFile = opts.readFile ?? ((p: string) => readFileSync(p, "utf8"));
  const source = createTargetSource(opts.targets);
  return {
    kind: "ssh",
    targets: () => source.current().map((t) => ({ entity: t.entity })),
    // A fixed list has nothing to re-read; only a provider gets `refresh`.
    ...(typeof opts.targets === "function"
      ? {
          refresh: async (): Promise<void> => {
            await source.load();
          },
        }
      : {}),
    async collect(target: HostTarget, deadline: Date): Promise<HostFacts> {
      const cfg = (await source.load()).find((t) => t.entity === target.entity);
      if (!cfg) throw new HostFactsError("unsupported", "the target is not configured");
      if (deadline.getTime() <= clock().getTime()) {
        throw new HostFactsError("timeout", "the collection did not finish before its deadline");
      }
      let known: ReturnType<typeof parseKnownHosts>;
      try {
        known = loadKnownHosts(cfg, readFile);
      } catch {
        throw new HostFactsError("host-key-mismatch", "the known-hosts entries cannot be read");
      }
      let privateKey: string;
      try {
        privateKey = await resolvePrivateKey(cfg.privateKey);
      } catch (err) {
        throw new HostFactsError(
          "unauthorized",
          err instanceof KeyUnavailable ? err.message : "the credential cannot be read",
        );
      }
      const res = await exec({
        address: cfg.address,
        port: cfg.port,
        user: cfg.user,
        privateKey,
        command: cfg.sudo ? `sudo -n ${COLLECTOR_PATH}` : "sh -s",
        stdin: cfg.sudo ? null : COLLECTOR_SCRIPT,
        deadline,
        checkHostKey: (key) => checkHostKey(known, cfg.address, cfg.port, key),
      });
      try {
        return parseCollectorOutput(res.stdout, { entity: cfg.entity, now: clock() });
      } catch (err) {
        if (cfg.sudo && isHostFactsError(err, "unsupported")) {
          if (SUDO_REFUSED.test(res.stderr)) {
            throw new HostFactsError(
              "unauthorized",
              "the sudo rule for the collector is missing or does not allow it",
            );
          }
          throw new HostFactsError(
            "unsupported",
            `the collector is not installed at ${COLLECTOR_PATH} on the host`,
          );
        }
        throw err;
      }
    },
  };
};

/**
 * The key text for a target: the value of its identityEnv is either the key itself or the path of
 * a file that holds it. Errors never include the value.
 */
export const resolveIdentity = (
  value: string,
  readFile: (path: string) => string = (p) => readFileSync(p, "utf8"),
): string => {
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(value)) return value;
  try {
    return readFile(value.trim());
  } catch {
    throw new Error("the identity file cannot be read");
  }
};
