// The host access service (spec 064, ADR-0043): how infra-plane logs in to each host. It layers the
// app's `host-access` records over the hygiene hosts file (D2), tracks the source of every field,
// resolves a key by its name at the moment of use (D3), and writes records with compare-and-set.
//
// A key is only ever named. `readKey` is the one place a value passes through, and it hands the
// value to the caller that needs it (the SSH adapters' resolver); no view, error, log line or
// audit entry built here holds one. The store has no delete, so a reset writes a tombstone.
import {
  HOST_ENTITY_PATTERN,
  type HostAccessFields,
  type HostAccessList,
  type HostAccessSources,
  type HostAccessTestResult,
  type HostAccessView,
  type HostKeyRef,
  type HostKeyRefView,
  hostAccessFieldsSchema,
} from "@infra-plane/contracts";
import { type Actor, actorKeyOf } from "../../domain/audit.js";
import { GateError } from "../../domain/plan.js";
import { redactSecrets } from "../../domain/redact.js";
import { isPortError } from "../../ports/errors.js";
import { type HostFactsPort, isHostFactsError } from "../../ports/host-facts.js";
import type { RecordStorePort, StoredRecord } from "../../ports/record-store.js";

/** The hosts file's entry for one host, as the configuration holds it (variable names, no keys). */
export interface HostAccessFileTarget {
  readonly entity: string;
  readonly address: string;
  readonly port: number;
  readonly user: string;
  readonly identityEnv: string;
  readonly knownHostsPath: string;
  readonly sudo: boolean;
  readonly patch?: { readonly user: string; readonly identityEnv: string };
  /** The drill account (spec 082): owns the archive drill base folder on this host. */
  readonly drill?: { readonly user: string; readonly identityEnv: string };
  /** The runbook account (spec 119): the user a runbook's host command runs as. */
  readonly runbook?: { readonly user: string; readonly identityEnv: string };
}

/** The stored form of an app override. `removed` marks a reset (the store cannot delete). */
export interface HostAccessRecord extends StoredRecord {
  readonly entity: string;
  readonly fields: HostAccessFields;
  readonly removed: boolean;
  readonly updatedAt: string;
  readonly updatedBy: string;
}

/** A host's effective settings, with names only. Adapters resolve the keys per call. */
export interface EffectiveHostAccess {
  readonly entity: string;
  readonly address: string;
  readonly port: number;
  readonly hygiene: {
    readonly user: string;
    readonly keyRef: HostKeyRefView;
    readonly sudo: boolean;
  };
  readonly patch: { readonly user: string; readonly keyRef: HostKeyRefView } | null;
  /** The drill account (spec 082); null when the host has none. */
  readonly drill: { readonly user: string; readonly keyRef: HostKeyRefView } | null;
  /** The runbook account (spec 119); null when the host has none. */
  readonly runbook: { readonly user: string; readonly keyRef: HostKeyRefView } | null;
  /** Public known-hosts lines held by the app; empty when the file's path is used. */
  readonly knownHosts: readonly string[];
  readonly knownHostsPath: string | null;
}

/** Thrown when a key's variable is not set. Carries the name only, never a value. */
export class HostKeyNotAvailableError extends Error {
  constructor(readonly keyName: string) {
    super(`key not available: ${keyName}`);
    this.name = "HostKeyNotAvailableError";
  }
}

export const isHostKeyNotAvailable = (err: unknown): err is HostKeyNotAvailableError =>
  err instanceof HostKeyNotAvailableError;

/** Reads one environment variable; injected so tests need no real environment. */
export type HostEnvReader = (name: string) => string | undefined;

export interface HostAccessService {
  /** True under the demo: the settings are shown and writes are refused. */
  readonly readOnly: boolean;
  list(): Promise<HostAccessList>;
  /** Null when neither the file nor the app knows the host. */
  get(entity: string): Promise<HostAccessView | null>;
  /** Operator only. `expectedVersion` null creates; a number must match the stored version. */
  set(
    actor: Actor,
    entity: string,
    fields: HostAccessFields,
    expectedVersion: number | null,
  ): Promise<HostAccessView>;
  /** Operator only. An undefined `expectedVersion` skips the version check. */
  disable(actor: Actor, entity: string, expectedVersion?: number | null): Promise<HostAccessView>;
  enable(actor: Actor, entity: string, expectedVersion?: number | null): Promise<HostAccessView>;
  /** Drops the app record. Returns what was dropped, and the host as it is now (null if gone). */
  reset(
    actor: Actor,
    entity: string,
    expectedVersion?: number | null,
  ): Promise<{ removed: HostAccessFields; host: HostAccessView | null }>;
  /** Re-reads the records and returns the enabled, complete hosts. Refreshes the sync cache. */
  targets(): Promise<readonly EffectiveHostAccess[]>;
  /** The last targets read; empty before the first read. */
  cachedTargets(): readonly EffectiveHostAccess[];
  /** The key text for a reference, from the injected reader. Throws HostKeyNotAvailableError. */
  readKey(ref: HostKeyRefView): string;
  /** Wires the facts port that "test connection" collects through. */
  bindFacts(port: Pick<HostFactsPort, "collect">): void;
  /** One read-only collection for one host; nothing is stored. */
  test(entity: string): Promise<HostAccessTestResult>;
}

type Src = "file" | "app" | null;

interface Merged {
  readonly view: HostAccessView;
  readonly effective: EffectiveHostAccess | null;
}

const EMPTY_SOURCES: HostAccessSources = {
  address: null,
  port: null,
  hygieneUser: null,
  hygieneKey: null,
  hygieneSudo: null,
  patchUser: null,
  patchKey: null,
  drillUser: null,
  drillKey: null,
  runbookUser: null,
  runbookKey: null,
  knownHosts: null,
  enabled: null,
};

const present = (f: HostAccessFields): boolean => Object.keys(f).length > 0;

/** Merges one host. Pure: the status is added by the caller, which holds the key reader. */
export const mergeHostAccess = (
  entity: string,
  file: HostAccessFileTarget | undefined,
  record: HostAccessRecord | undefined,
  keyAvailable: (ref: HostKeyRefView) => boolean,
): Merged | null => {
  const live = record && !record.removed ? record : undefined;
  if (!file && !live) return null;
  const app: HostAccessFields = live?.fields ?? {};
  const origin: "file" | "app" = file ? "file" : "app";
  const pick = <T>(a: T | undefined, f: T | undefined): { v: T | null; s: Src } =>
    a !== undefined
      ? { v: a, s: "app" }
      : f !== undefined
        ? { v: f, s: "file" }
        : { v: null, s: null };

  const address = pick(app.address, file?.address);
  const port = pick(app.port, file?.port);
  const hUser = pick(app.hygiene?.user, file?.user);
  const hKey = pick<HostKeyRefView>(
    app.hygiene?.keyRef,
    file ? { kind: "env", name: file.identityEnv } : undefined,
  );
  const hSudo = pick(app.hygiene?.sudo, file?.sudo);
  const pUser = pick(app.patch?.user, file?.patch?.user);
  const pKey = pick<HostKeyRefView>(
    app.patch?.keyRef,
    file?.patch ? { kind: "env", name: file.patch.identityEnv } : undefined,
  );
  const dUser = pick(app.drill?.user, file?.drill?.user);
  const dKey = pick<HostKeyRefView>(
    app.drill?.keyRef,
    file?.drill ? { kind: "env", name: file.drill.identityEnv } : undefined,
  );
  const rUser = pick(app.runbook?.user, file?.runbook?.user);
  const rKey = pick<HostKeyRefView>(
    app.runbook?.keyRef,
    file?.runbook ? { kind: "env", name: file.runbook.identityEnv } : undefined,
  );
  const lines = app.knownHosts && app.knownHosts.length > 0 ? [...app.knownHosts] : [];
  const knownSrc: Src = lines.length > 0 ? "app" : file ? "file" : null;
  const enabled = app.enabled ?? true;
  const enabledSrc: Src = app.enabled !== undefined ? "app" : origin;

  const patch = pUser.v !== null && pKey.v !== null ? { user: pUser.v, keyRef: pKey.v } : null;
  const drill = dUser.v !== null && dKey.v !== null ? { user: dUser.v, keyRef: dKey.v } : null;
  const runbook = rUser.v !== null && rKey.v !== null ? { user: rUser.v, keyRef: rKey.v } : null;
  const knownHostsPath = lines.length > 0 ? null : (file?.knownHostsPath ?? null);

  const keyNames = [
    hKey.v,
    patch?.keyRef ?? null,
    drill?.keyRef ?? null,
    runbook?.keyRef ?? null,
  ].filter((k): k is HostKeyRefView => k !== null);
  const missing = keyNames.find((k) => !keyAvailable(k));
  const status = !enabled
    ? "disabled"
    : missing
      ? `key-not-available:${missing.name}`
      : lines.length === 0 && knownHostsPath === null
        ? "host-key-unknown"
        : "ok";

  const view: HostAccessView = {
    entity,
    origin,
    version: live ? live.version : null,
    address: address.v,
    port: port.v ?? 22,
    hygiene: { user: hUser.v, keyRef: hKey.v, sudo: hSudo.v ?? false },
    patch: pUser.v !== null || pKey.v !== null ? { user: pUser.v, keyRef: pKey.v } : null,
    drill: dUser.v !== null || dKey.v !== null ? { user: dUser.v, keyRef: dKey.v } : null,
    runbook: rUser.v !== null || rKey.v !== null ? { user: rUser.v, keyRef: rKey.v } : null,
    knownHosts: lines,
    knownHostsPath,
    enabled,
    sources: {
      ...EMPTY_SOURCES,
      address: address.s,
      port: port.s,
      hygieneUser: hUser.s,
      hygieneKey: hKey.s,
      hygieneSudo: hSudo.s,
      patchUser: pUser.s,
      patchKey: pKey.s,
      drillUser: dUser.s,
      drillKey: dKey.s,
      runbookUser: rUser.s,
      runbookKey: rKey.s,
      knownHosts: knownSrc,
      enabled: enabledSrc,
    },
    status,
    overrides: app,
  };
  const effective: EffectiveHostAccess | null =
    address.v !== null && hUser.v !== null && hKey.v !== null
      ? {
          entity,
          address: address.v,
          port: port.v ?? 22,
          hygiene: { user: hUser.v, keyRef: hKey.v, sudo: hSudo.v ?? false },
          patch,
          drill,
          runbook,
          knownHosts: lines,
          knownHostsPath,
        }
      : null;
  return { view, effective };
};

export interface HostAccessServiceOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  /** The hosts file's entries (the baseline); empty for `IP_HYGIENE=ssh` with no file. */
  readonly fileTargets?: readonly HostAccessFileTarget[];
  /** Reads a key's variable by name. Default: process.env. */
  readonly readEnv?: HostEnvReader;
  /** Time "test connection" may take. Default 30 000 ms. */
  readonly testTimeoutMs?: number;
}

const idOf = (entity: string): string => `host-access:${entity}`;
const PAGE = 100;

const invalid = (paths: string[]): GateError =>
  new GateError("host_access.invalid", `invalid host access settings: ${paths.join(", ")}`);

export const createHostAccessService = (opts: HostAccessServiceOptions): HostAccessService => {
  const files = new Map((opts.fileTargets ?? []).map((t) => [t.entity, t]));
  const readEnv: HostEnvReader = opts.readEnv ?? ((n) => process.env[n]);
  const keyAvailable = (ref: HostKeyRefView): boolean => {
    const v = ref.kind === "env" ? readEnv(ref.name) : undefined;
    return v !== undefined && v !== "";
  };
  let cache: readonly EffectiveHostAccess[] = [];
  let facts: Pick<HostFactsPort, "collect"> | null = null;

  const loadRecords = async (): Promise<Map<string, HostAccessRecord>> => {
    const out = new Map<string, HostAccessRecord>();
    let cursor: string | undefined;
    for (let i = 0; i < 50; i++) {
      const res = await opts.store.query<HostAccessRecord>(
        "host-access",
        {},
        { limit: PAGE, ...(cursor ? { cursor } : {}) },
      );
      for (const r of res.items) out.set(r.entity, r);
      if (!res.nextCursor) break;
      cursor = res.nextCursor;
    }
    return out;
  };

  const mergedAll = async (): Promise<Merged[]> => {
    const records = await loadRecords();
    const entities = new Set([...files.keys(), ...records.keys()]);
    const out: Merged[] = [];
    for (const e of [...entities].sort()) {
      const m = mergeHostAccess(e, files.get(e), records.get(e), keyAvailable);
      if (m) out.push(m);
    }
    cache = out
      .filter((m) => m.effective && m.view.enabled)
      .map((m) => m.effective as EffectiveHostAccess);
    return out;
  };

  const one = async (
    entity: string,
  ): Promise<{ merged: Merged | null; record?: HostAccessRecord }> => {
    const record = await opts.store.get<HostAccessRecord>("host-access", idOf(entity));
    return {
      merged: mergeHostAccess(entity, files.get(entity), record ?? undefined, keyAvailable),
      ...(record ? { record } : {}),
    };
  };

  const guard = (actor: Actor, entity: string): void => {
    if (actor.kind !== "operator") {
      throw new GateError("not-operator", "only an operator can change host access");
    }
    if (!HOST_ENTITY_PATTERN.test(entity)) {
      throw new GateError("host_access.invalid", "invalid host access settings: entity");
    }
  };

  const conflict = (): GateError =>
    new GateError(
      "host_access.conflict",
      "The host access settings changed; reload and try again.",
    );

  /** Writes the fields of a host (a tombstone when none are left) and returns the new view. */
  const write = async (
    actor: Actor,
    entity: string,
    fields: HostAccessFields,
    existing: HostAccessRecord | undefined,
    checkVersion: number | null | undefined,
  ): Promise<HostAccessView | null> => {
    const live = existing && !existing.removed ? existing : undefined;
    if (checkVersion !== undefined) {
      if ((live?.version ?? null) !== checkVersion) throw conflict();
    }
    const now = opts.clock();
    const removed = !present(fields);
    if (removed && !existing) return (await one(entity)).merged?.view ?? null;
    const next: HostAccessRecord = {
      id: idOf(entity),
      version: existing ? existing.version + 1 : 1,
      createdAt: existing?.createdAt ?? now,
      entity,
      fields,
      removed,
      updatedAt: now.toISOString(),
      updatedBy: actorKeyOf(actor),
    };
    try {
      if (existing) await opts.store.compareAndSet("host-access", next.id, existing.version, next);
      else await opts.store.put("host-access", next);
    } catch (err) {
      if (isPortError(err, "Exists") || isPortError(err, "VersionConflict")) throw conflict();
      throw err;
    }
    await mergedAll();
    return (await one(entity)).merged?.view ?? null;
  };

  const requireHost = async (entity: string) => {
    const got = await one(entity);
    if (!got.merged) {
      throw new GateError("host_access.not_found", "That host is not set up for access.");
    }
    return got as { merged: Merged; record?: HostAccessRecord };
  };

  const cleanFields = (f: HostAccessFields): HostAccessFields => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(f)) {
      if (v === undefined) continue;
      if (v !== null && typeof v === "object" && !Array.isArray(v)) {
        const inner = Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined));
        if (Object.keys(inner).length > 0) out[k] = inner;
      } else out[k] = v;
    }
    return out as HostAccessFields;
  };

  const setEnabled = async (
    actor: Actor,
    entity: string,
    on: boolean,
    expectedVersion: number | null | undefined,
  ): Promise<HostAccessView> => {
    guard(actor, entity);
    const { record } = await requireHost(entity);
    const live = record && !record.removed ? record : undefined;
    const base = { ...(live?.fields ?? {}) };
    if (on) {
      delete base.enabled;
    } else base.enabled = false;
    const view = await write(actor, entity, cleanFields(base), record, expectedVersion);
    if (!view) throw new GateError("host_access.not_found", "That host is not set up for access.");
    return view;
  };

  return {
    readOnly: false,

    async list() {
      const all = await mergedAll();
      return { mode: "ssh", readOnly: false, note: null, hosts: all.map((m) => m.view) };
    },

    async get(entity) {
      if (!HOST_ENTITY_PATTERN.test(entity)) return null;
      return (await one(entity)).merged?.view ?? null;
    },

    async set(actor, entity, fields, expectedVersion) {
      guard(actor, entity);
      const parsed = hostAccessFieldsSchema.safeParse(fields);
      if (!parsed.success) {
        throw invalid([
          ...new Set(parsed.error.issues.map((i) => i.path.map(String).join(".") || "(fields)")),
        ]);
      }
      let next = cleanFields(parsed.data);
      const { record } = await one(entity);
      const live = record && !record.removed ? record : undefined;
      if (next.enabled === undefined && live?.fields.enabled !== undefined) {
        next = { ...next, enabled: live.fields.enabled };
      }
      // The result must be a complete host, and a patch account must be whole.
      const trial = mergeHostAccess(
        entity,
        files.get(entity),
        {
          ...(record ?? { id: idOf(entity), version: 1, createdAt: opts.clock() }),
          entity,
          fields: next,
          removed: false,
          updatedAt: "",
          updatedBy: "",
        } as HostAccessRecord,
        () => true,
      );
      const bad: string[] = [];
      if (trial?.view.address == null) bad.push("address");
      if (trial?.view.hygiene.user == null) bad.push("hygiene.user");
      if (trial?.view.hygiene.keyRef == null) bad.push("hygiene.keyRef");
      const p = trial?.view.patch;
      if (p && (p.user === null || p.keyRef === null)) bad.push("patch");
      const d = trial?.view.drill;
      if (d && (d.user === null || d.keyRef === null)) bad.push("drill");
      const r = trial?.view.runbook;
      if (r && (r.user === null || r.keyRef === null)) bad.push("runbook");
      if (bad.length > 0) throw invalid(bad);
      const view = await write(actor, entity, next, record, expectedVersion);
      if (!view)
        throw new GateError("host_access.not_found", "That host is not set up for access.");
      return view;
    },

    disable: (actor, entity, expectedVersion) => setEnabled(actor, entity, false, expectedVersion),
    enable: (actor, entity, expectedVersion) => setEnabled(actor, entity, true, expectedVersion),

    async reset(actor, entity, expectedVersion) {
      guard(actor, entity);
      const { record } = await requireHost(entity);
      const live = record && !record.removed ? record : undefined;
      const removed = live?.fields ?? {};
      const view = await write(actor, entity, {}, record, expectedVersion);
      return { removed, host: view };
    },

    async targets() {
      await mergedAll();
      return cache;
    },
    cachedTargets: () => cache,

    readKey(ref) {
      const v = ref.kind === "env" ? readEnv(ref.name) : undefined;
      if (v === undefined || v === "") throw new HostKeyNotAvailableError(ref.name);
      return v;
    },

    bindFacts(port) {
      facts = port;
    },

    async test(entity) {
      const at = opts.clock().toISOString();
      const got = await one(entity);
      if (!got.merged) {
        throw new GateError("host_access.not_found", "That host is not set up for access.");
      }
      if (!got.merged.view.enabled) return { entity, result: "disabled", detail: null, at };
      if (!facts) throw new GateError("host_access.read_only", "No host collection is configured.");
      await mergedAll();
      const deadline = new Date(opts.clock().getTime() + (opts.testTimeoutMs ?? 30_000));
      try {
        await facts.collect({ entity }, deadline);
        return { entity, result: "ok", detail: null, at };
      } catch (err) {
        if (isHostFactsError(err)) {
          return { entity, result: err.word, detail: redactSecrets(err.message).slice(0, 200), at };
        }
        return { entity, result: "unreachable", detail: null, at };
      }
    },
  };
};

/** The demo's service: it lists nothing and refuses every write (IP_HYGIENE=fake). */
export const createReadOnlyHostAccess = (): HostAccessService => {
  const refuse = (): never => {
    throw new GateError(
      "host_access.read_only",
      "Host access is read-only with IP_HYGIENE=fake; set IP_HYGIENE=ssh to edit it.",
    );
  };
  return {
    readOnly: true,
    list: async () => ({
      mode: "fake",
      readOnly: true,
      note: "Host access is read-only in the demo (IP_HYGIENE=fake). Set IP_HYGIENE=ssh to edit it.",
      hosts: [],
    }),
    get: async () => null,
    set: async () => refuse(),
    disable: async () => refuse(),
    enable: async () => refuse(),
    reset: async () => refuse(),
    targets: async () => [],
    cachedTargets: () => [],
    readKey: (ref) => {
      throw new HostKeyNotAvailableError(ref.name);
    },
    bindFacts: () => undefined,
    test: async () => refuse(),
  };
};

export type { HostKeyRef };
