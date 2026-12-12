// Targets as a provider (spec 064 D5): the SSH adapters read the hosts they act on through a
// function, so a change made in the app applies on the next call without a restart. The old form,
// a fixed array, is wrapped into a provider. A key is resolved per call through a resolver, so a
// missing variable fails only that host, and its name (never a value) is the only thing said.
import { HostKeyNotAvailableError } from "@infra-plane/core";
import { parseKnownHosts } from "./known-hosts.js";

/** A private key's text, or a function that reads it at the moment of use. */
export type KeySource = string | (() => string | Promise<string>);

/** A fixed list, or a function (sync or async) that returns the current list. */
export type TargetProvider<T> = readonly T[] | (() => readonly T[] | Promise<readonly T[]>);

export interface TargetSource<T> {
  /** The targets now: fresh for a sync provider, the last loaded for an async one. */
  current(): readonly T[];
  /** Loads the targets; awaits an async provider. */
  load(): Promise<readonly T[]>;
}

const isPromise = <V>(v: V | Promise<V>): v is Promise<V> =>
  typeof (v as { then?: unknown } | null)?.then === "function";

export const createTargetSource = <T>(provider: TargetProvider<T>): TargetSource<T> => {
  let snapshot: readonly T[] = typeof provider === "function" ? [] : provider;
  return {
    current() {
      if (typeof provider !== "function") return provider;
      const r = provider();
      if (isPromise(r)) {
        r.then(
          (v) => {
            snapshot = v;
          },
          () => undefined,
        );
        return snapshot;
      }
      snapshot = r;
      return r;
    },
    async load() {
      const v = typeof provider === "function" ? await provider() : provider;
      snapshot = v;
      return v;
    },
  };
};

/** Thrown inside an adapter when a key cannot be read; the adapter turns it into its own error. */
export class KeyUnavailable extends Error {
  constructor(readonly keyName: string | null) {
    super(keyName ? `key not available: ${keyName}` : "the credential cannot be read");
    this.name = "KeyUnavailable";
  }
}

/** The key text; a failure names the variable when the resolver says it, and nothing else. */
export const resolvePrivateKey = async (source: KeySource): Promise<string> => {
  if (typeof source === "string") return source;
  try {
    return await source();
  } catch (err) {
    throw new KeyUnavailable(err instanceof HostKeyNotAvailableError ? err.keyName : null);
  }
};

/** Where a target's host keys come from: inline lines (the app) or a file (the hosts file). */
export interface KnownHostsSource {
  readonly knownHostsPath?: string | undefined;
  readonly knownHosts?: readonly string[] | undefined;
}

/** Parses the known-hosts entries; throws when there are neither lines nor a readable file. */
export const loadKnownHosts = (
  cfg: KnownHostsSource,
  readFile: (path: string) => string,
): ReturnType<typeof parseKnownHosts> => {
  if (cfg.knownHosts && cfg.knownHosts.length > 0) {
    return parseKnownHosts(cfg.knownHosts.join("\n"));
  }
  if (cfg.knownHostsPath) return parseKnownHosts(readFile(cfg.knownHostsPath));
  throw new Error("no known-hosts lines and no path");
};
