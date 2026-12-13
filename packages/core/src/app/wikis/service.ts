// The wiki configuration service (spec 121): which wikis the docs tools read besides the bundled
// `app-docs`. It layers the app's `wiki` records over the file entries of IP_WIKIS_FILE the way host
// access layers `host-access` records over the hosts file (spec 064): a record overrides the file
// entry with the same name, can disable it, and is never written back to the file.
//
// The service owns one live `Map<string, WikiPort>`: the docs tools read it on every call, so a
// wiki set or removed in Settings is there on the next turn, with no restart. A wiki whose folder
// cannot be read is listed with its problem and left out of the map; it never blocks the others.
// The store has no delete, so a remove writes a tombstone. Nothing here reads a clock but the one
// injected, and the folder itself is read by the injected `build`, so core holds no adapter.
import {
  BUNDLED_WIKI_NAME,
  type WikiConfigEntry,
  type WikiFields,
  type WikiList,
  type WikiOrigin,
  type WikiProblemView,
  type WikiStatus,
  type WikiView,
  wikiConfigEntrySchema,
  wikiFieldsSchema,
  wikiNameSchema,
} from "@infra-plane/contracts";
import { type Actor, actorKeyOf } from "../../domain/audit.js";
import { GateError } from "../../domain/plan.js";
import { redactSecrets } from "../../domain/redact.js";
import { isPortError } from "../../ports/errors.js";
import type { RecordStorePort, StoredRecord } from "../../ports/record-store.js";
import type { WikiPort } from "../../ports/wiki.js";

/** The stored form of an app override. `removed` marks a remove (the store cannot delete). */
export interface WikiRecord extends StoredRecord {
  readonly name: string;
  readonly fields: WikiFields;
  readonly removed: boolean;
  readonly updatedAt: string;
  readonly updatedBy: string;
}

/** A wiki the adapter opened: the port, and what is wrong with it (notes it reports, not serves). */
export interface WikiBuild {
  readonly port: WikiPort;
  readonly problems: readonly WikiProblemView[];
}

/**
 * Opens one configured wiki. Throws when it cannot be read at all (a missing folder); the service
 * then lists the wiki as unreadable. The adapter for `entry.adapter` is chosen by the caller.
 */
export type WikiBuilder = (entry: WikiConfigEntry) => WikiBuild;

export interface WikiConfigService {
  /**
   * The wikis the docs tools read, by name: the bundled wiki and every enabled, readable
   * configured wiki. One live object, updated in place when the configuration changes.
   */
  readonly wikis: ReadonlyMap<string, WikiPort>;
  /** Re-reads the records and rebuilds the wikis. Start-up awaits it once. */
  refresh(): Promise<void>;
  list(): Promise<WikiList>;
  /** Null when neither the file nor the app knows the wiki (the bundled wiki is listed too). */
  get(name: string): Promise<WikiView | null>;
  /** Operator only. `expectedVersion` null creates; a number must match the stored version. */
  set(
    actor: Actor,
    name: string,
    fields: WikiFields,
    expectedVersion: number | null,
  ): Promise<WikiView>;
  /** Operator only. Drops the app record; a file wiki falls back to the file's entry. */
  remove(
    actor: Actor,
    name: string,
    expectedVersion?: number | null,
  ): Promise<{ removed: WikiFields; wiki: WikiView | null }>;
  /**
   * True when at least one wiki besides the bundled one is known (from the file or the app):
   * only then is `wiki_list` offered to agents, so a deployment that configures no wiki keeps its
   * tool list as it was.
   */
  configured(): boolean;
  /** One line per problem across every wiki, for the start-up log. */
  problemLines(): readonly string[];
}

export interface WikiConfigServiceOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  /** The wikis file's entries (the baseline), already schema-checked. */
  readonly fileEntries?: readonly WikiConfigEntry[];
  readonly build: WikiBuilder;
  /** The bundled wiki when it is on, with what its own validation found; null under IP_APP_DOCS=off. */
  readonly bundled?: {
    readonly port: WikiPort;
    readonly problems: readonly WikiProblemView[];
  } | null;
  /** Why the bundled wiki is not served (an unreadable folder), shown as its problem. */
  readonly bundledError?: string | null;
}

const idOf = (name: string): string => `wiki:${name}`;
const PAGE = 100;
const present = (f: WikiFields): boolean => Object.keys(f).length > 0;

const invalid = (paths: string[]): GateError =>
  new GateError("wiki.invalid", `invalid wiki settings: ${paths.join(", ")}`);
const conflict = (): GateError =>
  new GateError("wiki.conflict", "The wiki settings changed; reload and try again.");
const notFound = (): GateError => new GateError("wiki.not_found", "That wiki is not configured.");

interface Resolved {
  readonly view: WikiView;
  readonly port: WikiPort | null;
}

/** The configured fields of one wiki: the file's entry with the app's fields over it. */
export const mergeWikiFields = (
  file: WikiConfigEntry | undefined,
  fields: WikiFields,
): Partial<WikiConfigEntry> => ({
  ...(file ?? {}),
  ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)),
});

const countNotes = (port: WikiPort): number => port.index().reduce((n, s) => n + s.notes.length, 0);

const safe = (message: string): string => redactSecrets(message).slice(0, 300);

export const createWikiConfigService = (opts: WikiConfigServiceOptions): WikiConfigService => {
  const files = new Map((opts.fileEntries ?? []).map((e) => [e.name, e]));
  const live = new Map<string, WikiPort>();
  let resolved: readonly Resolved[] = [];
  let latest = 0;

  const bundledResolved = (): Resolved | null => {
    if (opts.bundled) {
      const d = opts.bundled.port.describe();
      const status: WikiStatus = opts.bundled.problems.length > 0 ? "problems" : "ok";
      return {
        port: opts.bundled.port,
        view: {
          name: d.name,
          label: d.label,
          origin: "bundled",
          adapter: null,
          path: null,
          versionConfig: null,
          version: d.version,
          enabled: true,
          notes: countNotes(opts.bundled.port),
          problems: [...opts.bundled.problems],
          status,
          recordVersion: null,
          overrides: {},
        },
      };
    }
    if (opts.bundledError) {
      return {
        port: null,
        view: {
          name: BUNDLED_WIKI_NAME,
          label: "App docs",
          origin: "bundled",
          adapter: null,
          path: null,
          versionConfig: null,
          version: null,
          enabled: true,
          notes: 0,
          problems: [{ note: null, message: safe(opts.bundledError) }],
          status: "unreadable",
          recordVersion: null,
          overrides: {},
        },
      };
    }
    return null;
  };

  /** One configured wiki: merged, checked complete, opened. Never throws. */
  const resolveOne = (
    name: string,
    file: WikiConfigEntry | undefined,
    record: WikiRecord | undefined,
  ): Resolved | null => {
    const liveRec = record && !record.removed ? record : undefined;
    if (!file && !liveRec) return null;
    const fields = liveRec?.fields ?? {};
    const origin: WikiOrigin = file ? "file" : "app";
    const merged = mergeWikiFields(file, fields);
    const base = {
      name,
      label: merged.label ?? name,
      origin,
      adapter: merged.adapter ?? null,
      path: merged.path ?? null,
      versionConfig: merged.version ?? null,
      enabled: merged.enabled ?? true,
      recordVersion: liveRec ? liveRec.version : null,
      overrides: fields,
    } as const;
    const complete = wikiConfigEntrySchema.safeParse({ ...merged, name });
    if (!complete.success) {
      const missing = [...new Set(complete.error.issues.map((i) => i.path.join(".") || "(entry)"))];
      return {
        port: null,
        view: {
          ...base,
          version: null,
          notes: 0,
          problems: [
            { note: null, message: `the wiki settings are incomplete: ${missing.join(", ")}` },
          ],
          status: "unreadable",
        },
      };
    }
    const entry = complete.data;
    if (!entry.enabled) {
      return {
        port: null,
        view: { ...base, version: null, notes: 0, problems: [], status: "disabled" },
      };
    }
    try {
      const built = opts.build(entry);
      const problems = built.problems.map((p) => ({ note: p.note, message: safe(p.message) }));
      return {
        port: built.port,
        view: {
          ...base,
          version: built.port.describe().version,
          notes: countNotes(built.port),
          problems,
          status: problems.length > 0 ? "problems" : "ok",
        },
      };
    } catch (err) {
      return {
        port: null,
        view: {
          ...base,
          version: null,
          notes: 0,
          problems: [
            {
              note: null,
              message: safe(err instanceof Error ? err.message : "the wiki cannot be read"),
            },
          ],
          status: "unreadable",
        },
      };
    }
  };

  const loadRecords = async (): Promise<Map<string, WikiRecord>> => {
    const out = new Map<string, WikiRecord>();
    let cursor: string | undefined;
    for (let i = 0; i < 50; i++) {
      const res = await opts.store.query<WikiRecord>(
        "wiki",
        {},
        { limit: PAGE, ...(cursor ? { cursor } : {}) },
      );
      for (const r of res.items) out.set(r.name, r);
      if (!res.nextCursor) break;
      cursor = res.nextCursor;
    }
    return out;
  };

  const resolveAll = (records: ReadonlyMap<string, WikiRecord>): Resolved[] => {
    const out: Resolved[] = [];
    const bundled = bundledResolved();
    if (bundled) out.push(bundled);
    for (const name of [...new Set([...files.keys(), ...records.keys()])].sort()) {
      const r = resolveOne(name, files.get(name), records.get(name));
      if (r) out.push(r);
    }
    return out;
  };

  const refresh = async (): Promise<void> => {
    const mine = ++latest;
    const next = resolveAll(await loadRecords());
    // A slower, older refresh must not overwrite a newer one.
    if (mine !== latest) return;
    resolved = next;
    live.clear();
    for (const r of next) if (r.port) live.set(r.view.name, r.port);
  };

  const one = async (name: string): Promise<{ resolved: Resolved | null; record?: WikiRecord }> => {
    const record = await opts.store.get<WikiRecord>("wiki", idOf(name));
    return {
      resolved: resolveOne(name, files.get(name), record ?? undefined),
      ...(record ? { record } : {}),
    };
  };

  const guard = (actor: Actor, name: string): void => {
    if (actor.kind !== "operator") {
      throw new GateError("not-operator", "only an operator can change the wikis");
    }
    if (name === BUNDLED_WIKI_NAME) {
      throw new GateError(
        "wiki.invalid",
        `${BUNDLED_WIKI_NAME} is the bundled wiki and cannot be changed`,
      );
    }
    if (!wikiNameSchema.safeParse(name).success) throw invalid(["name"]);
  };

  const cleanFields = (f: WikiFields): WikiFields =>
    Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined)) as WikiFields;

  /** Writes the fields of a wiki (a tombstone when none are left); returns the new view. */
  const write = async (
    actor: Actor,
    name: string,
    fields: WikiFields,
    existing: WikiRecord | undefined,
    checkVersion: number | null | undefined,
  ): Promise<WikiView | null> => {
    const liveRec = existing && !existing.removed ? existing : undefined;
    if (checkVersion !== undefined && (liveRec?.version ?? null) !== checkVersion) {
      throw conflict();
    }
    const now = opts.clock();
    const removed = !present(fields);
    if (removed && !existing) return (await one(name)).resolved?.view ?? null;
    const next: WikiRecord = {
      id: idOf(name),
      version: existing ? existing.version + 1 : 1,
      createdAt: existing?.createdAt ?? now,
      name,
      fields,
      removed,
      updatedAt: now.toISOString(),
      updatedBy: actorKeyOf(actor),
    };
    try {
      if (existing) await opts.store.compareAndSet("wiki", next.id, existing.version, next);
      else await opts.store.put("wiki", next);
    } catch (err) {
      if (isPortError(err, "Exists") || isPortError(err, "VersionConflict")) throw conflict();
      throw err;
    }
    await refresh();
    return (await one(name)).resolved?.view ?? null;
  };

  // Before the records are read the live map already holds the bundled wiki and the file's wikis,
  // so the docs tools work from the first turn; `refresh()` then layers the app's records.
  resolved = resolveAll(new Map());
  for (const r of resolved) if (r.port) live.set(r.view.name, r.port);

  return {
    wikis: live,
    refresh,

    async list() {
      await refresh();
      return { wikis: resolved.map((r) => r.view) };
    },

    async get(name) {
      if (name === BUNDLED_WIKI_NAME) return bundledResolved()?.view ?? null;
      if (!wikiNameSchema.safeParse(name).success) return null;
      return (await one(name)).resolved?.view ?? null;
    },

    async set(actor, name, fields, expectedVersion) {
      guard(actor, name);
      const parsed = wikiFieldsSchema.safeParse(fields);
      if (!parsed.success) {
        throw invalid([
          ...new Set(parsed.error.issues.map((i) => i.path.map(String).join(".") || "(fields)")),
        ]);
      }
      let next = cleanFields(parsed.data);
      const { record } = await one(name);
      const liveRec = record && !record.removed ? record : undefined;
      if (next.enabled === undefined && liveRec?.fields.enabled !== undefined) {
        next = { ...next, enabled: liveRec.fields.enabled };
      }
      // The result must be a complete wiki, whatever the file supplies.
      const complete = wikiConfigEntrySchema.safeParse({
        ...mergeWikiFields(files.get(name), next),
        name,
      });
      if (!complete.success) {
        throw invalid([
          ...new Set(complete.error.issues.map((i) => i.path.join(".") || "(entry)")),
        ]);
      }
      const view = await write(actor, name, next, record, expectedVersion);
      if (!view) throw notFound();
      return view;
    },

    async remove(actor, name, expectedVersion) {
      guard(actor, name);
      const { resolved: got, record } = await one(name);
      if (!got) throw notFound();
      const liveRec = record && !record.removed ? record : undefined;
      const removed = liveRec?.fields ?? {};
      const wiki = await write(actor, name, {}, record, expectedVersion);
      return { removed, wiki };
    },

    configured: () => resolved.some((r) => r.view.origin !== "bundled"),

    problemLines() {
      return resolved.flatMap((r) =>
        r.view.problems.map((p) => `${r.view.name}: ${p.note ? `${p.note}: ` : ""}${p.message}`),
      );
    },
  };
};
