// The bundle registry (spec 178 D1): named sets of gateway tools, each served as its own MCP
// endpoint. Same layering as the upstream registry (ADR-0043): app `mcp-bundle` records over the
// baseline file's `bundles:` list; a file entry is overridden per field or disabled, never deleted;
// the store has no delete, so a reset writes a tombstone. Writes use compare-and-set.
import {
  type Actor,
  BUNDLE_PATH_PREFIX,
  bundleToolUpstream,
  type GatewayLimits,
  type LimitStatus,
  MCP_UPSTREAM_NAME_PATTERN,
  type McpBundleFields,
  type McpBundleFileEntry,
  type McpBundleList,
  type McpBundleView,
  mcpBundleFieldsSchema,
} from "@infra-plane/contracts";
import { GatewayError } from "./errors.js";
import { type GatewayStoredRecord, type GatewayStorePort, isStoreError } from "./ports/store.js";
import { actorKeyOf } from "./util/actor-key.js";

/** The stored form of an app override. `removed` marks a reset (the store cannot delete). */
export interface McpBundleRecord extends GatewayStoredRecord {
  readonly name: string;
  readonly fields: McpBundleFields;
  readonly removed: boolean;
  readonly updatedAt: string;
  readonly updatedBy: string;
}

/** A bundle's effective settings, as the relay uses them. */
export interface EffectiveBundle {
  readonly name: string;
  readonly enabled: boolean;
  readonly description: string;
  readonly tools: readonly string[];
  readonly searchOnly: boolean;
  readonly limits: GatewayLimits;
}

export interface GatewayBundleService {
  list(): Promise<McpBundleList>;
  get(name: string): Promise<McpBundleView | null>;
  /** The effective settings (disabled ones included), for the relay. Null when unknown. */
  resolve(name: string): Promise<EffectiveBundle | null>;
  set(
    actor: Actor,
    name: string,
    fields: McpBundleFields,
    expectedVersion: number | null,
  ): Promise<McpBundleView>;
  disable(actor: Actor, name: string, expectedVersion?: number | null): Promise<McpBundleView>;
  enable(actor: Actor, name: string, expectedVersion?: number | null): Promise<McpBundleView>;
  reset(
    actor: Actor,
    name: string,
    expectedVersion?: number | null,
  ): Promise<{ removed: McpBundleFields; bundle: McpBundleView | null }>;
}

export interface GatewayBundleServiceOptions {
  readonly store: GatewayStorePort;
  readonly clock: () => Date;
  readonly fileEntries?: readonly McpBundleFileEntry[];
  /** True when the upstream is set up (file or app); an app record naming another is a 422. */
  readonly upstreamExists: (name: string) => Promise<boolean>;
  /** Limits in force for a bundle, with the bucket's fill; default: none. */
  readonly limitStatus?: (name: string, own: GatewayLimits | undefined) => LimitStatus;
  /** Whether tool search is on (shown in the list). */
  readonly searchEnabled?: boolean;
  readonly onChanged?: (name: string) => void;
}

type Src = "file" | "app" | null;

const idOf = (name: string): string => `mcp-bundle:${name}`;
const PAGE = 100;
const NO_LIMITS: LimitStatus = { perCaller: null, perUpstream: null };
const present = (f: McpBundleFields): boolean => Object.keys(f).length > 0;

const invalid = (paths: string[]): GatewayError =>
  new GatewayError("mcp_bundle.invalid", `invalid bundle settings: ${paths.join(", ")}`);

interface Merged {
  readonly view: McpBundleView;
  readonly effective: EffectiveBundle;
}

export const mergeBundle = (
  name: string,
  file: McpBundleFileEntry | undefined,
  record: McpBundleRecord | undefined,
  limitStatus: (name: string, own: GatewayLimits | undefined) => LimitStatus = () => NO_LIMITS,
  knownUpstreams?: ReadonlySet<string>,
): Merged | null => {
  const live = record && !record.removed ? record : undefined;
  if (!file && !live) return null;
  const app: McpBundleFields = live?.fields ?? {};
  const pick = <T>(a: T | undefined, f: T | undefined, d: T): { v: T; s: Src } =>
    a !== undefined
      ? { v: a, s: "app" }
      : f !== undefined
        ? { v: f, s: "file" }
        : { v: d, s: null };
  const description = pick(app.description, file?.description, "");
  const tools = pick<string[]>(app.tools, file?.tools, []);
  const enabled = pick(app.enabled, file?.enabled, true);
  const searchOnly = pick(app.searchOnly, file?.searchOnly, false);
  const limits = pick<GatewayLimits | undefined>(app.limits, file?.limits, undefined);
  const unknown = knownUpstreams
    ? [
        ...new Set(
          tools.v
            .map((t) => bundleToolUpstream(t))
            .filter((u): u is string => u !== null && !knownUpstreams.has(u)),
        ),
      ]
    : [];
  const view: McpBundleView = {
    name,
    origin: file ? "file" : "app",
    version: live ? live.version : null,
    enabled: enabled.v,
    description: description.v,
    tools: [...tools.v],
    searchOnly: searchOnly.v,
    unknownUpstreams: unknown,
    sources: {
      description: description.s,
      tools: tools.s,
      enabled: enabled.s ?? (file ? "file" : "app"),
      searchOnly: searchOnly.s,
      limits: limits.s,
    },
    limits: limitStatus(name, limits.v),
    path: `${BUNDLE_PATH_PREFIX}/${name}`,
    overrides: app,
  };
  return {
    view,
    effective: {
      name,
      enabled: enabled.v,
      description: description.v,
      tools: tools.v,
      searchOnly: searchOnly.v,
      limits: limits.v ?? {},
    },
  };
};

export const createGatewayBundles = (opts: GatewayBundleServiceOptions): GatewayBundleService => {
  const files = new Map((opts.fileEntries ?? []).map((e) => [e.name, e]));
  const status = opts.limitStatus ?? (() => NO_LIMITS);

  const loadRecords = async (): Promise<Map<string, McpBundleRecord>> => {
    const out = new Map<string, McpBundleRecord>();
    let cursor: string | undefined;
    for (let i = 0; i < 50; i++) {
      const res = await opts.store.query<McpBundleRecord>(
        "mcp-bundle",
        {},
        { limit: PAGE, ...(cursor ? { cursor } : {}) },
      );
      for (const r of res.items) out.set(r.name, r);
      if (!res.nextCursor) break;
      cursor = res.nextCursor;
    }
    return out;
  };

  const mergeOne = (name: string, record: McpBundleRecord | undefined) =>
    mergeBundle(name, files.get(name), record, status);

  const one = async (name: string) => {
    const record = await opts.store.get<McpBundleRecord>("mcp-bundle", idOf(name));
    return { merged: mergeOne(name, record ?? undefined), ...(record ? { record } : {}) };
  };

  const guard = (actor: Actor, name: string): void => {
    if (actor.kind !== "operator") {
      throw new GatewayError("not-operator", "only an operator can change bundles");
    }
    if (!MCP_UPSTREAM_NAME_PATTERN.test(name)) throw invalid(["name"]);
  };
  const conflict = () =>
    new GatewayError("mcp_bundle.conflict", "The bundle changed; reload and try again.");
  const notFound = () => new GatewayError("mcp_bundle.not_found", "That bundle is not set up.");

  const write = async (
    actor: Actor,
    name: string,
    fields: McpBundleFields,
    existing: McpBundleRecord | undefined,
    checkVersion: number | null | undefined,
  ): Promise<McpBundleView | null> => {
    const live = existing && !existing.removed ? existing : undefined;
    if (checkVersion !== undefined && (live?.version ?? null) !== checkVersion) throw conflict();
    const now = opts.clock();
    const removed = !present(fields);
    if (removed && !existing) return (await one(name)).merged?.view ?? null;
    const next: McpBundleRecord = {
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
      if (existing) await opts.store.compareAndSet("mcp-bundle", next.id, existing.version, next);
      else await opts.store.put("mcp-bundle", next);
    } catch (err) {
      if (isStoreError(err, "Exists") || isStoreError(err, "VersionConflict")) throw conflict();
      throw err;
    }
    opts.onChanged?.(name);
    return (await one(name)).merged?.view ?? null;
  };

  const setEnabled = async (
    actor: Actor,
    name: string,
    on: boolean,
    expectedVersion: number | null | undefined,
  ): Promise<McpBundleView> => {
    guard(actor, name);
    const got = await one(name);
    if (!got.merged) throw notFound();
    const live = got.record && !got.record.removed ? got.record : undefined;
    const base: McpBundleFields = { ...(live?.fields ?? {}) };
    if (on) delete base.enabled;
    else base.enabled = false;
    const view = await write(actor, name, base, got.record, expectedVersion);
    if (!view) throw notFound();
    return view;
  };

  /** Every upstream a view names that is not set up (checked per call: upstreams can change). */
  const withUnknown = async (view: McpBundleView): Promise<McpBundleView> => {
    const names = [...new Set(view.tools.map((t) => bundleToolUpstream(t)))].filter(
      (n): n is string => n !== null,
    );
    const unknown: string[] = [];
    for (const n of names) if (!(await opts.upstreamExists(n))) unknown.push(n);
    return { ...view, unknownUpstreams: unknown };
  };

  return {
    async list() {
      const records = await loadRecords();
      const names = new Set([...files.keys(), ...records.keys()]);
      const bundles: McpBundleView[] = [];
      for (const n of [...names].sort()) {
        const m = mergeOne(n, records.get(n));
        if (m) bundles.push(await withUnknown(m.view));
      }
      return { bundles, searchEnabled: opts.searchEnabled ?? false };
    },

    async get(name) {
      if (!MCP_UPSTREAM_NAME_PATTERN.test(name)) return null;
      const view = (await one(name)).merged?.view;
      return view ? withUnknown(view) : null;
    },

    async resolve(name) {
      if (!MCP_UPSTREAM_NAME_PATTERN.test(name)) return null;
      return (await one(name)).merged?.effective ?? null;
    },

    async set(actor, name, fields, expectedVersion) {
      guard(actor, name);
      const parsed = mcpBundleFieldsSchema.safeParse(fields);
      if (!parsed.success) {
        throw invalid([
          ...new Set(parsed.error.issues.map((i) => i.path.map(String).join(".") || "(fields)")),
        ]);
      }
      const next: McpBundleFields = Object.fromEntries(
        Object.entries(parsed.data).filter(([, v]) => v !== undefined),
      );
      const { record } = await one(name);
      const live = record && !record.removed ? record : undefined;
      if (next.enabled === undefined && live?.fields.enabled !== undefined) {
        next.enabled = live.fields.enabled;
      }
      const trial = mergeBundle(name, files.get(name), {
        ...(record ?? { id: idOf(name), version: 1, createdAt: opts.clock() }),
        name,
        fields: next,
        removed: false,
        updatedAt: "",
        updatedBy: "",
      } as McpBundleRecord);
      const bad: string[] = [];
      if (!trial || trial.effective.tools.length === 0) bad.push("tools");
      else {
        for (const t of trial.effective.tools) {
          const u = bundleToolUpstream(t);
          if (u === null || !(await opts.upstreamExists(u))) {
            bad.push(`tools (unknown upstream ${u ?? t})`);
            break;
          }
        }
      }
      if (bad.length > 0) throw invalid(bad);
      const view = await write(actor, name, next, record, expectedVersion);
      if (!view) throw notFound();
      return view;
    },

    disable: (actor, name, v) => setEnabled(actor, name, false, v),
    enable: (actor, name, v) => setEnabled(actor, name, true, v),

    async reset(actor, name, expectedVersion) {
      guard(actor, name);
      const got = await one(name);
      if (!got.merged) throw notFound();
      const live = got.record && !got.record.removed ? got.record : undefined;
      const removed = live?.fields ?? {};
      const view = await write(actor, name, {}, got.record, expectedVersion);
      return { removed, bundle: view };
    },
  };
};
