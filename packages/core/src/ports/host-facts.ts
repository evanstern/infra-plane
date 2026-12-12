// Host-facts port (ADR-0029, spec 048): what a host says about its patches, reboot flag, login
// accounts and authorized SSH keys, in neutral nouns. SSH is the first adapter. The port has no
// other operation: it can never run an arbitrary command, and it never writes to a host.
// Adapters throw only HostFactsError, with one of the five words, and never put a credential or a
// key body in a message.
import type { HostErrorWord, HostFacts } from "@infra-plane/contracts";

export { MAX_HOST_UPDATES } from "@infra-plane/contracts";
export type { HostErrorWord, HostFacts };

/** A host the port can reach, placed on an inventory entity (`vm:<vmid>` or `node:<name>`). */
export interface HostTarget {
  readonly entity: string;
}

export class HostFactsError extends Error {
  readonly word: HostErrorWord;

  constructor(word: HostErrorWord, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = `HostFactsError(${word})`;
    this.word = word;
  }
}

export const isHostFactsError = (err: unknown, word?: HostErrorWord): err is HostFactsError =>
  err instanceof HostFactsError && (word === undefined || err.word === word);

export interface HostFactsPort {
  /** "ssh" | "fake" | later others. */
  readonly kind: string;
  /** The hosts this port can reach. */
  targets(): readonly HostTarget[];
  /**
   * Re-reads the targets from a live source (the host access settings, spec 064) so the next
   * `targets()` and `collect` see a change without a restart. Absent for a fixed list.
   */
  refresh?(): Promise<void>;
  /**
   * Collects the facts of one target. A `deadline` already past throws `timeout`.
   * Throws HostFactsError for every failure.
   */
  collect(target: HostTarget, deadline: Date): Promise<HostFacts>;
}
