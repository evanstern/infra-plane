// Host-command port (ADR-0075, spec 119): runs one shell command on a host as the host's runbook
// account, for an operator's runbook run after a plan that shows the exact text was approved.
// ADR-0042 says the host-actions port can never run an arbitrary command, and it still can't: this
// is a separate port, wired only to the write gate's `host.command` family, with no agent tool in
// front of it. A command that exits non-zero is a result, not an error. Adapters throw only
// HostCommandError, with one of the five host error words, and never put a credential, a key or a
// host string in a message. Output is capped per stream.
import type { HostCommandResult, HostErrorWord } from "@infra-plane/contracts";
import type { HostTarget } from "./host-facts.js";

export {
  HOST_COMMAND_MAX_CHARS,
  HOST_COMMAND_OUTPUT_MAX,
  HOST_COMMAND_TIMEOUT_DEFAULT_SEC,
  HOST_COMMAND_TIMEOUT_MAX_SEC,
} from "@infra-plane/contracts";
export type { HostCommandResult, HostErrorWord };

/** A host the port can run a command on, with the user name of its runbook account. */
export interface HostCommandTarget extends HostTarget {
  /** The runbook account's user name (never a key). */
  readonly account: string;
}

export interface HostCommandRequest {
  /** The command text, run by `/bin/sh -c` on the host. */
  readonly command: string;
  readonly timeoutMs: number;
}

export class HostCommandError extends Error {
  readonly word: HostErrorWord;

  constructor(word: HostErrorWord, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = `HostCommandError(${word})`;
    this.word = word;
  }
}

export const isHostCommandError = (err: unknown, word?: HostErrorWord): err is HostCommandError =>
  err instanceof HostCommandError && (word === undefined || err.word === word);

export interface HostCommandPort {
  /** "ssh" | "fake". */
  readonly kind: string;
  /** The hosts that have a runbook account, each placed on an inventory entity. */
  targets(): readonly HostCommandTarget[];
  /** Re-reads the targets from a live source (the host access settings); absent for a fixed list. */
  refresh?(): Promise<void>;
  /**
   * Runs the command on one target and returns its exit code and capped output. A non-zero exit is
   * a result. A `deadline` already past throws `timeout`; so does a command still running at the
   * deadline or after `timeoutMs`. Throws HostCommandError for every other failure.
   */
  run(target: HostTarget, request: HostCommandRequest, deadline: Date): Promise<HostCommandResult>;
}
