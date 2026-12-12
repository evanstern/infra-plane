// Shared pieces of the proxy-routes and dns-records ports (ADR-0062, spec 074): the typed error
// with one of six words, the per-item result of an apply, and the managed-directory transport the
// traefik-file adapter writes through. Adapters throw only NetworkError and never put a
// credential, a key or a host string in a message.
import type { NetworkErrorWord, NetworkOp } from "@infra-plane/contracts";

export { NETWORK_ERROR_WORDS } from "@infra-plane/contracts";
export type { NetworkErrorWord, NetworkOp };

export class NetworkError extends Error {
  readonly word: NetworkErrorWord;

  constructor(word: NetworkErrorWord, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = `NetworkError(${word})`;
    this.word = word;
  }
}

export const isNetworkError = (err: unknown, word?: NetworkErrorWord): err is NetworkError =>
  err instanceof NetworkError && (word === undefined || err.word === word);

/** What one item of an apply came to. A failed item never stops the rest from being tried. */
export interface ChangeResult {
  /** The route name, or `<name> <type>` for a record. */
  readonly item: string;
  readonly op: NetworkOp;
  readonly ok: boolean;
  readonly errorWord: NetworkErrorWord | null;
}

/** A file in a managed directory. */
export interface ManagedFile {
  readonly name: string;
  readonly content: string;
}

/**
 * One directory the traefik-file adapter writes through, local or over ssh. The transport is made
 * for one directory and one name prefix and refuses every other name (`Invalid`-style
 * NetworkError `refused`): no path separator, no leading dot, the prefix required. `write` is
 * atomic (a temporary file, then a rename in the same directory). It has no other operation:
 * there is no way to run a command or reach another path.
 */
export interface ManagedDirTransport {
  /** "local" | "ssh" | later others. */
  readonly kind: string;
  /** Every regular file in the directory whose name starts with the prefix, with its content. */
  list(deadline: Date): Promise<readonly ManagedFile[]>;
  write(name: string, content: string, deadline: Date): Promise<void>;
  remove(name: string, deadline: Date): Promise<void>;
}

/** The checks every transport applies to a file name. */
export const MANAGED_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
export const isManagedName = (name: string, prefix: string): boolean =>
  name.startsWith(prefix) &&
  name.length > prefix.length &&
  MANAGED_NAME_RE.test(name) &&
  !name.includes("..");
