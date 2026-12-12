// The SSH host-command adapter (ADR-0075, spec 119). It logs in as a host's runbook account and
// runs one shell command, `/bin/sh -c '<command>'`, for an operator's runbook run after the plan
// that shows the exact text was approved. It is a separate adapter from the patch adapter and uses
// a separate account: nothing that holds the patch, drill or hygiene key can reach it. It reuses
// the SSH transport and the strict known-hosts check, never logs or returns a credential, and maps
// every failure to one of the five words. A command that exits non-zero is a result.
import { readFileSync } from "node:fs";
import {
  HOST_COMMAND_OUTPUT_MAX,
  HostCommandError,
  type HostCommandPort,
  type HostCommandRequest,
  type HostCommandResult,
  type HostErrorWord,
  type HostTarget,
  isHostFactsError,
} from "@infra-plane/core";
import { checkHostKey, type parseKnownHosts } from "./known-hosts.js";
import { type SshExec, ssh2Exec } from "./ssh.js";
import {
  createTargetSource,
  type KeySource,
  KeyUnavailable,
  loadKnownHosts,
  resolvePrivateKey,
  type TargetProvider,
} from "./targets.js";

/** One host a command can run on. `user` is the runbook account, never another account. */
export interface SshCommandTargetConfig {
  readonly entity: string;
  readonly address: string;
  readonly port: number;
  readonly user: string;
  readonly privateKey: KeySource;
  readonly knownHostsPath?: string | undefined;
  readonly knownHosts?: readonly string[] | undefined;
}

export interface SshHostCommandOptions {
  /** Only these hosts can run a command: the targets whose entry has a runbook account. */
  readonly targets: TargetProvider<SshCommandTargetConfig>;
  readonly clock?: () => Date;
  /** The SSH transport. Default: the ssh2 client. Tests inject recorded output. */
  readonly exec?: SshExec;
  /** Reads the known-hosts file. Default: UTF-8 from disk. */
  readonly readFile?: (path: string) => string;
}

const MESSAGES: Record<HostErrorWord, string> = {
  unreachable: "the host could not be reached over SSH",
  unauthorized: "the host refused the runbook account or key",
  "host-key-mismatch": "the host key does not match the known-hosts file",
  timeout: "the command did not finish before its deadline",
  unsupported: "the host did not answer in a form this adapter can read",
};

/** Single-quotes a text for a POSIX shell: an embedded quote becomes `'\''`. */
export const shellQuote = (text: string): string => `'${text.replace(/'/g, `'\\''`)}'`;

/** The one command line this adapter sends: the text, handed to `/bin/sh -c` as one word. */
export const commandLineOf = (command: string): string => `/bin/sh -c ${shellQuote(command)}`;

/** Four bytes a character is the most UTF-8 needs, so the byte cap never cuts a kept character short. */
const BYTE_CAP = HOST_COMMAND_OUTPUT_MAX * 4;

export const createSshHostCommand = (opts: SshHostCommandOptions): HostCommandPort => {
  const clock = opts.clock ?? (() => new Date());
  const exec = opts.exec ?? ssh2Exec;
  const readFile = opts.readFile ?? ((p: string) => readFileSync(p, "utf8"));
  const source = createTargetSource(opts.targets);
  return {
    kind: "ssh",
    targets: () => source.current().map((t) => ({ entity: t.entity, account: t.user })),
    ...(typeof opts.targets === "function"
      ? {
          refresh: async (): Promise<void> => {
            await source.load();
          },
        }
      : {}),
    async run(
      target: HostTarget,
      request: HostCommandRequest,
      deadline: Date,
    ): Promise<HostCommandResult> {
      const command: unknown = request?.command;
      if (typeof command !== "string" || command.trim() === "" || command.includes("\0")) {
        throw new HostCommandError("unsupported", "the command is empty or not text");
      }
      const timeoutMs: unknown = request.timeoutMs;
      if (typeof timeoutMs !== "number" || !Number.isFinite(timeoutMs) || timeoutMs < 1) {
        throw new HostCommandError("unsupported", "the timeout must be a positive number");
      }
      const cfg = (await source.load()).find((t) => t.entity === target.entity);
      if (!cfg) throw new HostCommandError("unsupported", "the target has no runbook account");
      const started = clock().getTime();
      if (deadline.getTime() <= started) {
        throw new HostCommandError("timeout", MESSAGES.timeout);
      }
      let known: ReturnType<typeof parseKnownHosts>;
      try {
        known = loadKnownHosts(cfg, readFile);
      } catch {
        throw new HostCommandError("host-key-mismatch", "the known-hosts entries cannot be read");
      }
      let privateKey: string;
      try {
        privateKey = await resolvePrivateKey(cfg.privateKey);
      } catch (err) {
        throw new HostCommandError(
          "unauthorized",
          err instanceof KeyUnavailable ? err.message : "the credential cannot be read",
        );
      }
      // The command may take its own timeout, or what is left of the deadline, whichever is less.
      const limit = new Date(Math.min(deadline.getTime(), started + timeoutMs));
      let res: Awaited<ReturnType<SshExec>>;
      try {
        res = await exec({
          address: cfg.address,
          port: cfg.port,
          user: cfg.user,
          privateKey,
          command: commandLineOf(command),
          stdin: null,
          deadline: limit,
          checkHostKey: (key) => checkHostKey(known, cfg.address, cfg.port, key),
          capOutputBytes: BYTE_CAP,
        });
      } catch (err) {
        const word: HostErrorWord = isHostFactsError(err) ? err.word : "unreachable";
        throw new HostCommandError(word, MESSAGES[word]);
      }
      const out = res.stdout.slice(0, HOST_COMMAND_OUTPUT_MAX);
      const errText = res.stderr.slice(0, HOST_COMMAND_OUTPUT_MAX);
      return {
        // No code means the remote side ended the command with a signal.
        exitCode: res.code ?? -1,
        stdout: out,
        stderr: errText,
        durationMs: Math.max(0, clock().getTime() - started),
        truncated:
          res.truncated === true ||
          out.length < res.stdout.length ||
          errText.length < res.stderr.length,
      };
    },
  };
};
