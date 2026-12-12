// The secret inventory service (spec 057, FR-003): reads every configured secret source, joins the
// references (what stacks use) with the managed entries (what a manager holds) through the
// configured mapping rules, applies the rotation rules and produces a state per secret. It stores
// nothing; reads are cached for a ttl. No port it reads has a value, so none can appear here.
import type {
  SecretFinding,
  SecretInventory,
  SecretMeta,
  SecretRef,
  SecretRow,
  SecretRule,
  SecretSourceStatus,
  SecretState,
} from "@infra-plane/contracts";
import { SECRET_DUE_DAYS, SECRET_STATES } from "@infra-plane/contracts";
import { globMatch } from "../domain/glob.js";
import { GateError } from "../domain/plan.js";
import { redactSecrets } from "../domain/redact.js";
import { isPortError } from "../ports/errors.js";
import type {
  SecretListing,
  SecretSourceDescription,
  SecretSourcePort,
} from "../ports/secret-source.js";
import type { CatalogService } from "./catalog.js";

/**
 * Joins a reference to a managed entry. `ref` is a glob over `<stack>/<NAME>`; `entry` is the
 * managed entry `<folder>/<name>` (or just `<name>` when it has no folder), with `{host}`,
 * `{stack}`, `{unit}`, `{name}` (the reference name as written) and `{kebab}` (lower case, `_` as
 * `-`) filled in. The first matching rule wins.
 */
export interface SecretMappingRule {
  readonly ref: string;
  readonly entry: string;
}

export interface SecretsService {
  /** The configured sources, without reading them. */
  sources(): readonly SecretSourceDescription[];
  /** Every secret, worst first. Never throws for a bad source. */
  inventory(): Promise<SecretInventory>;
  /**
   * The rows one stack (`host/stack`) or one catalog service references. Throws `secrets.bad_entity`
   * for a key that is neither a stack nor a known service.
   */
  forEntity(entity: string): Promise<SecretInventory>;
}

export interface SecretsServiceOptions {
  readonly sources: readonly SecretSourcePort[];
  readonly mapping?: readonly SecretMappingRule[];
  /** First match wins, matched against `<folder>/<name>` or `<name>`. */
  readonly rotation?: readonly SecretRule[];
  /** The catalog, as a function because it may be built later; resolves a service to its stack. */
  readonly catalog?: () => Pick<CatalogService, "get"> | undefined;
  readonly clock: () => Date;
  /** How long one read stays fresh. Default 15 000 ms. */
  readonly ttlMs?: number;
  /** Per-source read deadline. Default 10 000 ms. */
  readonly readTimeoutMs?: number;
}

const DAY_MS = 86_400_000;
const NAME_MAX = 40;

const errText = (e: unknown): string =>
  redactSecrets(e instanceof Error ? e.message : String(e)).slice(0, 300);

const entryKey = (m: Pick<SecretMeta, "folder" | "name">): string =>
  m.folder ? `${m.folder}/${m.name}` : m.name;

const kebab = (s: string): string => s.toLowerCase().replace(/_/g, "-");

const fill = (template: string, r: SecretRef): string =>
  template
    .replaceAll("{host}", r.host)
    .replaceAll("{stack}", r.stack)
    .replaceAll("{unit}", r.unit ?? "")
    .replaceAll("{name}", r.name)
    .replaceAll("{kebab}", kebab(r.name));

const shown = (name: string): string => (name.length > NAME_MAX ? name.slice(0, NAME_MAX) : name);

interface Read {
  readonly desc: SecretSourceDescription;
  readonly listing: SecretListing | null;
  readonly error: string | null;
  readonly readAt: Date;
}

const stateOrder = (s: SecretState): number => SECRET_STATES.indexOf(s);

export const createSecretsService = (opts: SecretsServiceOptions): SecretsService => {
  const ttlMs = opts.ttlMs ?? 15_000;
  const timeoutMs = opts.readTimeoutMs ?? 10_000;
  const ports = [...opts.sources];
  const descs = ports.map((p) => p.describe());
  const seen = new Set<string>();
  for (const d of descs) {
    if (seen.has(d.id)) throw new Error(`duplicate secret source id: ${d.id}`);
    seen.add(d.id);
  }
  const mapping = opts.mapping ?? [];
  const rotation = opts.rotation ?? [];

  let cached: { fresh: number; value: SecretInventory } | null = null;
  let inflight: Promise<SecretInventory> | null = null;

  const readAll = async (): Promise<Read[]> => {
    const at = opts.clock();
    const deadline = new Date(Date.now() + timeoutMs);
    return Promise.all(
      ports.map(async (port, i): Promise<Read> => {
        const desc = descs[i] as SecretSourceDescription;
        try {
          return { desc, listing: await port.list(deadline), error: null, readAt: at };
        } catch (err) {
          if (!isPortError(err)) throw err;
          return { desc, listing: null, error: errText(err), readAt: at };
        }
      }),
    );
  };

  const ruleFor = (m: Pick<SecretMeta, "folder" | "name">): SecretRule | null => {
    const key = entryKey(m);
    return rotation.find((r) => globMatch(r.match, key) || globMatch(r.match, m.name)) ?? null;
  };

  const entryFor = (r: SecretRef, entries: Map<string, SecretMeta>): SecretMeta | null => {
    const where = `${r.stack}/${r.name}`;
    const rule = mapping.find((m) => globMatch(m.ref, where));
    if (!rule) return null;
    return entries.get(fill(rule.entry, r)) ?? null;
  };

  const stateOf = (
    entry: SecretMeta | null,
    managerFailed: boolean,
    now: Date,
  ): { state: SecretState; ageDays: number | null; rule: SecretRule | null } => {
    if (!entry) {
      return { state: managerFailed ? "unknown" : "unmanaged", ageDays: null, rule: null };
    }
    const at = entry.revisedAt ?? entry.createdAt;
    const ageDays =
      at === null || Number.isNaN(Date.parse(at))
        ? null
        : Math.max(0, Math.floor((now.getTime() - Date.parse(at)) / DAY_MS));
    const rule = ruleFor(entry);
    if (!rule) return { state: "no-rule", ageDays, rule: null };
    if (ageDays === null) return { state: "unknown", ageDays, rule };
    if (ageDays >= rule.rotateEveryDays) return { state: "overdue", ageDays, rule };
    if (ageDays >= rule.rotateEveryDays - SECRET_DUE_DAYS) return { state: "due", ageDays, rule };
    return { state: "fresh", ageDays, rule };
  };

  const build = (reads: Read[], now: Date): SecretInventory => {
    const managerReads = reads.filter((r) => r.desc.roles.includes("manager"));
    const managerFailed = managerReads.some((r) => r.listing === null);
    const entries = new Map<string, SecretMeta>();
    const refs: SecretRef[] = [];
    for (const r of reads) {
      for (const e of r.listing?.secrets ?? []) {
        const k = entryKey(e);
        if (!entries.has(k)) entries.set(k, e);
      }
      refs.push(...(r.listing?.references ?? []));
    }
    // Group: one row per managed entry that references map to, one per unmapped reference.
    const byEntry = new Map<string, SecretRef[]>();
    const unmapped = new Map<string, SecretRef[]>();
    for (const r of refs) {
      const e = entryFor(r, entries);
      const bucket = e ? byEntry : unmapped;
      const key = e ? entryKey(e) : `${r.host}/${r.stack}/${r.name}`;
      const list = bucket.get(key) ?? [];
      list.push(r);
      bucket.set(key, list);
    }
    const findings = (rs: readonly SecretRef[]): SecretFinding[] =>
      rs.some((r) => r.inlineValue) ? ["inline-value"] : [];
    const rows: SecretRow[] = [];
    for (const [k, e] of entries) {
      const rs = byEntry.get(k) ?? [];
      const s = stateOf(e, managerFailed, now);
      rows.push({
        key: `entry:${k}`,
        name: shown(e.name),
        entry: e,
        refs: rs,
        ageDays: s.ageDays,
        rule: s.rule,
        state: s.state,
        findings: findings(rs),
      });
    }
    for (const [k, rs] of unmapped) {
      const s = stateOf(null, managerFailed, now);
      rows.push({
        key: `ref:${k}`,
        name: shown((rs[0] as SecretRef).name),
        entry: null,
        refs: rs,
        ageDays: null,
        rule: null,
        state: s.state,
        findings: findings(rs),
      });
    }
    rows.sort(
      (a, b) =>
        stateOrder(a.state) - stateOrder(b.state) ||
        (b.ageDays ?? -1) - (a.ageDays ?? -1) ||
        a.key.localeCompare(b.key),
    );
    const sources: SecretSourceStatus[] = reads.map((r) => ({
      id: r.desc.id,
      kind: r.desc.kind,
      reachable: r.listing !== null,
      readAt: r.listing !== null ? r.readAt.toISOString() : null,
      error:
        r.error ??
        (r.listing && r.listing.issues.length > 0
          ? r.listing.issues
              .map((i) => i.message)
              .join("; ")
              .slice(0, 300)
          : null),
    }));
    return { rows, sources, readAt: now.toISOString() };
  };

  const inventory = async (): Promise<SecretInventory> => {
    if (cached && opts.clock().getTime() < cached.fresh) return cached.value;
    inflight ??= readAll()
      .then((reads) => {
        const value = build(reads, opts.clock());
        cached = { fresh: opts.clock().getTime() + ttlMs, value };
        return value;
      })
      .finally(() => {
        inflight = null;
      });
    return inflight;
  };

  return {
    sources: () => descs,
    inventory,
    async forEntity(entity) {
      let host: string;
      let stack: string;
      const slash = entity.indexOf("/");
      if (slash > 0 && slash < entity.length - 1 && !entity.includes(" ")) {
        host = entity.slice(0, slash);
        stack = entity.slice(slash + 1);
      } else {
        const catalog = opts.catalog?.();
        const entry =
          catalog && entity.length > 0 ? await catalog.get(entity).catch(() => null) : null;
        if (!entry) {
          throw new GateError(
            "secrets.bad_entity",
            "The entity must be a stack (host/stack) or a service in the catalog.",
          );
        }
        const placement = entry.placement;
        if (!placement || !("stack" in placement)) {
          return {
            rows: [],
            sources: (await inventory()).sources,
            readAt: opts.clock().toISOString(),
          };
        }
        const at = placement.stack.indexOf("/");
        host = placement.stack.slice(0, at);
        stack = placement.stack.slice(at + 1);
      }
      const all = await inventory();
      return {
        ...all,
        rows: all.rows.filter((row) => row.refs.some((r) => r.host === host && r.stack === stack)),
      };
    },
  };
};
