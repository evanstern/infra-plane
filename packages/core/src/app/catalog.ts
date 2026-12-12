// Catalog service (spec 046, ADR-0028): the app's one door to the service catalog port. It caches
// the last good list with its read time, serves it with an `unreachable` notice when a later read
// fails, and turns port errors into the four `catalog.*` registry codes (or `unreachable`) so a
// surface never sees a vendor or adapter message. Writes are operator only, keyed by the actor.
import { type Actor, actorKeyOf } from "../domain/audit.js";
import { GateError, type GateErrorCode } from "../domain/plan.js";
import { redactSecrets } from "../domain/redact.js";
import { isPortError } from "../ports/errors.js";
import type {
  CatalogEntry,
  CatalogEntryInput,
  ServiceCatalogPort,
  UnreadableCatalogEntry,
} from "../ports/service-catalog.js";
import { validateCatalogInput } from "./catalog-record.js";

export interface CatalogSnapshot {
  readonly entries: readonly CatalogEntry[];
  readonly unreadable: readonly UnreadableCatalogEntry[];
  /** Time of the last good read; null when the catalog was never read. */
  readonly readAt: Date | null;
  /** Why the latest read failed (redacted); null after a good read. */
  readonly unreachable: string | null;
}

export interface CatalogService {
  /** The catalog source's name from configuration. */
  readonly sourceName: string;
  /** False when the adapter cannot write (a read-only catalog). */
  writable(): boolean;
  /** The cached list; re-reads when older than the ttl. Never throws for an unreachable catalog. */
  list(): Promise<CatalogSnapshot>;
  /** Null when there is no such service. Throws a GateError when the catalog cannot be read. */
  get(name: string): Promise<CatalogEntry | null>;
  /**
   * Operator only. Creates (`expectedVersion` null) or updates a service. Throws a GateError:
   * not-operator, catalog.invalid, catalog.read_only, catalog.conflict, catalog.not_found,
   * unreachable.
   */
  put(
    actor: Actor,
    input: CatalogEntryInput,
    expectedVersion: number | null,
  ): Promise<CatalogEntry>;
}

export interface CatalogServiceOptions {
  readonly clock: () => Date;
  /** How long a list stays fresh. Default 30 000 ms. */
  readonly ttlMs?: number;
  /** Time one port call may take. Default 10 000 ms. */
  readonly timeoutMs?: number;
}

const errText = (e: unknown): string =>
  redactSecrets(e instanceof Error ? e.message : String(e)).slice(0, 300);

/** The registry code of a port error; the message is ours, never the adapter's. */
export const catalogRefusal = (err: unknown): GateError | null => {
  if (!isPortError(err)) return null;
  const table: Record<string, readonly [GateErrorCode, string]> = {
    Conflict: ["catalog.conflict", "The service entry changed; reload and try again."],
    Exists: ["catalog.conflict", "A service with that name already exists."],
    VersionConflict: ["catalog.conflict", "The service entry changed; reload and try again."],
    NotFound: ["catalog.not_found", "That service is not in the catalog."],
    Unsupported: ["catalog.read_only", "The service catalog cannot be written."],
    Forbidden: ["catalog.read_only", "The service catalog refused the write."],
    Invalid: ["catalog.invalid", "That service entry is not valid."],
    Unreachable: ["unreachable", "The service catalog cannot be reached; try again."],
  };
  const [code, message] = table[err.code] ?? ["unreachable", "The service catalog failed."];
  return new GateError(code, message);
};

export const createCatalogService = (
  port: ServiceCatalogPort,
  opts: CatalogServiceOptions,
): CatalogService => {
  const ttlMs = opts.ttlMs ?? 30_000;
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const deadline = () => new Date(opts.clock().getTime() + timeoutMs);

  let cache: CatalogSnapshot | null = null;
  let freshUntil = 0;
  let inflight: Promise<CatalogSnapshot> | null = null;

  const read = async (): Promise<CatalogSnapshot> => {
    try {
      const l = await port.list(deadline());
      const now = opts.clock();
      cache = { entries: l.entries, unreadable: l.unreadable, readAt: now, unreachable: null };
      freshUntil = now.getTime() + ttlMs;
    } catch (err) {
      if (!isPortError(err)) throw err;
      cache = {
        entries: cache?.entries ?? [],
        unreadable: cache?.unreadable ?? [],
        readAt: cache?.readAt ?? null,
        unreachable: errText(err),
      };
      // A failed read is retried on the next call, not after the ttl.
      freshUntil = 0;
    }
    return cache;
  };

  return {
    sourceName: port.name,
    writable: () => port.capabilities().write,

    async list() {
      if (cache && opts.clock().getTime() < freshUntil) return cache;
      inflight ??= read().finally(() => {
        inflight = null;
      });
      return inflight;
    },

    async get(name) {
      try {
        return await port.get(name, deadline());
      } catch (err) {
        throw catalogRefusal(err) ?? err;
      }
    },

    async put(actor, input, expectedVersion) {
      if (actor.kind !== "operator") {
        throw new GateError("not-operator", "only an operator can change the service catalog");
      }
      if (!port.capabilities().write) {
        throw new GateError("catalog.read_only", "The service catalog cannot be written.");
      }
      try {
        validateCatalogInput(input);
        const saved = await port.put(input, expectedVersion, actorKeyOf(actor), deadline());
        cache = null;
        freshUntil = 0;
        return saved;
      } catch (err) {
        throw catalogRefusal(err) ?? err;
      }
    },
  };
};
