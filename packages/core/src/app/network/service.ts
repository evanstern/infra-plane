// The network service (spec 074, FR-003, FR-007, R5): reads the declarations and each instance,
// compares them into rows for the Routes and DNS records tabs, builds the basis of a sync plan
// (changes, preview text, live and desired hashes), applies exactly the previewed changes, reads
// them back, and stores a `network-sync` record per apply and the `dns-managed` set per DNS
// instance. It holds no credential: ports do, and port errors carry only one of six words.
import { createHash } from "node:crypto";
import type {
  DeclarationsFile,
  NetworkErrorWord,
  NetworkSource,
  NetworkSyncChange,
  RecordRow,
  RecordsResponse,
  RouteRow,
  RoutesResponse,
} from "@infra-plane/contracts";
import { newId } from "../../domain/ids.js";
import { GateError } from "../../domain/plan.js";
import { redactSecrets } from "../../domain/redact.js";
import { unifiedDiff } from "../../domain/text-diff.js";
import type { DnsChange, DnsRecord, DnsRecordsPort } from "../../ports/dns-records.js";
import { dnsKey } from "../../ports/dns-records.js";
import { isPortError } from "../../ports/errors.js";
import { isNetworkError } from "../../ports/network.js";
import type { ProxyRoutesPort, RouteChange, RouteFile } from "../../ports/proxy-routes.js";
import type { RecordStorePort, StoredRecord } from "../../ports/record-store.js";
import {
  checkInstances,
  DeclarationsError,
  parseDeclarations,
  type RouteResolution,
  resolveRoute,
  type TargetResolver,
} from "./declarations.js";

export interface NetworkProxyInstance {
  readonly port: ProxyRoutesPort;
  /** The catalog service the Routes tab appears on. */
  readonly service: string | null;
}

export interface NetworkDnsInstance {
  readonly port: DnsRecordsPort;
  readonly service: string | null;
}

/** The declarations text as the caller read it, with the revision it came from. */
export interface DeclarationsText {
  readonly text: string;
  readonly file: string;
  readonly revision: string | null;
}

export interface NetworkServiceOptions {
  readonly store: RecordStorePort;
  readonly clock?: () => Date;
  readonly proxies: readonly NetworkProxyInstance[];
  readonly dns: readonly NetworkDnsInstance[];
  readonly declarations: () => Promise<DeclarationsText>;
  readonly resolver: TargetResolver;
  /** How long one port call may take. Default 10 000 ms. */
  readonly timeoutMs?: number;
}

/** One previewed item of a plan: what, how, and a digest of the text or value to write. */
export interface PlannedItem {
  readonly item: string;
  readonly op: "add" | "change" | "remove";
  readonly digest: string;
}

/** What a sync plan is made from. */
export interface SyncBasis {
  readonly role: "proxy" | "dns";
  readonly instance: string;
  readonly revision: string | null;
  readonly service: string | null;
  readonly planned: readonly PlannedItem[];
  /** The `route-diff` or `record-table` text, redacted. */
  readonly previewText: string;
  readonly liveHash: string;
  readonly desiredHash: string;
  /** Catalog services behind the changed items (for the blast radius), without duplicates. */
  readonly affectedServices: readonly string[];
  readonly rows: readonly (RouteRow | RecordRow)[];
  /**
   * The route files the app rendered for the proxy (spec 181): what a sandbox check reads. Empty for
   * a DNS basis.
   */
  readonly rendered?: readonly { readonly path: string; readonly content: string }[];
}

export interface SyncOutcome {
  readonly outcome: "succeeded" | "failed" | "unknown";
  readonly message: string;
  readonly changes: readonly NetworkSyncChange[];
}

export interface InstanceDrift {
  readonly instance: string;
  readonly kind: "proxy" | "dns";
  readonly service: string | null;
  readonly changed: number;
  readonly missing: number;
  readonly extra: number;
}

export interface NetworkService {
  /** The catalog service an instance is mapped to; null when it has none or is unknown. */
  serviceOf(instance: string): string | null;
  proxyIds(): readonly string[];
  dnsIds(): readonly string[];
  /** Rows and sources for one proxy (or all). Never throws for an instance that cannot be read. */
  routes(proxy?: string): Promise<RoutesResponse>;
  records(dns?: string): Promise<RecordsResponse>;
  /** The plan basis. Throws GateError: network.unknown_instance, routes/dns.up_to_date, precheck-failed, unreachable. */
  routeBasis(proxy: string, allowEmpty?: boolean): Promise<SyncBasis>;
  recordBasis(dns: string, allowEmpty?: boolean): Promise<SyncBasis>;
  /** Applies exactly the planned items (re-derived and checked by digest), reads back, stores a record. */
  runSync(input: {
    readonly planId: string;
    readonly role: "proxy" | "dns";
    readonly instance: string;
    readonly planned: readonly PlannedItem[];
    readonly deadline: Date;
  }): Promise<SyncOutcome>;
  /** The managed keys of a DNS instance (`<name> <type>`), from the last load or apply. */
  managedKeys(dns: string): readonly string[];
  /** Instances with any changed, missing or extra row, for the Inbox. Read failures are skipped. */
  drift(): Promise<readonly InstanceDrift[]>;
  /** Stored sync records, newest first, for the Timeline. */
  history(limit?: number): Promise<readonly SyncRecord[]>;
}

export interface SyncRecord extends StoredRecord {
  readonly planId: string;
  readonly action: "route.sync" | "dns.sync";
  readonly instance: string;
  readonly revision: string | null;
  readonly changes: readonly NetworkSyncChange[];
  readonly outcome: "succeeded" | "failed" | "unknown";
  readonly startedAt: string;
  readonly finishedAt: string | null;
}

interface ManagedRecord extends StoredRecord {
  readonly instance: string;
  readonly names: readonly string[];
}

const digestOf = (s: string): string => createHash("sha256").update(s).digest("hex").slice(0, 16);
const hashOf = (parts: readonly string[]): string =>
  createHash("sha256").update(JSON.stringify(parts)).digest("hex");

const wordOf = (e: unknown): NetworkErrorWord => {
  if (isNetworkError(e)) return e.word;
  if (isPortError(e, "Unreachable")) return "unreachable";
  return "unreachable";
};

const managedId = (instance: string): string => `urn:infra-plane:dns-managed:${instance}`;

const sorted = <T>(xs: readonly T[], key: (x: T) => string): T[] =>
  [...xs].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });

export const createNetworkService = (opts: NetworkServiceOptions): NetworkService => {
  const { store } = opts;
  const clock = opts.clock ?? (() => new Date());
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const proxyById = new Map(opts.proxies.map((p) => [p.port.describe().id, p]));
  const dnsById = new Map(opts.dns.map((d) => [d.port.describe().id, d]));
  const managed = new Map<string, Set<string>>();
  const loaded = new Set<string>();
  const deadline = (): Date => new Date(clock().getTime() + timeoutMs);

  const loadManaged = async (id: string): Promise<Set<string>> => {
    if (!loaded.has(id)) {
      const rec = await store.get<ManagedRecord>("dns-managed", managedId(id));
      managed.set(id, new Set(rec?.names ?? []));
      loaded.add(id);
    }
    return managed.get(id) ?? new Set();
  };

  const saveManaged = async (id: string, names: Set<string>): Promise<void> => {
    const now = clock();
    const next = [...names].sort();
    for (let attempt = 0; attempt < 5; attempt++) {
      const cur = await store.get<ManagedRecord>("dns-managed", managedId(id));
      const rec: ManagedRecord = {
        id: managedId(id),
        version: (cur?.version ?? 0) + 1,
        createdAt: cur?.createdAt ?? now,
        instance: id,
        names: next,
      };
      try {
        if (cur) await store.compareAndSet("dns-managed", rec.id, cur.version, rec);
        else await store.put("dns-managed", rec);
        return;
      } catch (e) {
        if (isPortError(e, "VersionConflict") || isPortError(e, "Exists")) continue;
        throw e;
      }
    }
  };

  /** The declarations as read now: parsed and checked; throws DeclarationsError. */
  const readDeclarations = async (): Promise<{
    file: DeclarationsFile;
    revision: string | null;
  }> => {
    const d = await opts.declarations();
    const file = parseDeclarations(d.text, d.file);
    checkInstances(file, d.file, [...proxyById.keys()], [...dnsById.keys()]);
    return { file, revision: d.revision };
  };

  const source = (
    kind: "proxy" | "dns",
    id: string,
    adapter: string,
    service: string | null,
    errorWord: NetworkErrorWord | null,
    revision: string | null,
  ): NetworkSource => ({
    instance: id,
    kind,
    adapter,
    service,
    ok: errorWord === null,
    errorWord,
    revision,
  });

  // ---- routes ---------------------------------------------------------------------------------

  interface RouteRead {
    readonly rows: RouteRow[];
    readonly live: readonly RouteFile[];
    readonly desired: readonly RouteFile[];
    readonly resolutions: readonly RouteResolution[];
    readonly revision: string | null;
  }

  const readRoutes = async (id: string, inst: NetworkProxyInstance): Promise<RouteRead> => {
    const { file, revision } = await readDeclarations();
    const mine = file.routes.filter((r) => r.proxy === id);
    const resolutions = await Promise.all(mine.map((r) => resolveRoute(r, opts.resolver)));
    const resolved = resolutions.flatMap((r) => (r.resolved ? [r.resolved] : []));
    const desired = inst.port.render(resolved);
    const live = await inst.port.listLive(deadline());
    const liveBy = new Map(live.map((f) => [f.name, f]));
    const desiredBy = new Map(desired.map((f) => [f.name, f]));
    const rows: RouteRow[] = [];
    for (const r of resolutions) {
      const name = r.route.name;
      if (r.resolved === null) {
        const l = liveBy.get(name);
        rows.push({
          name,
          state: "unresolved",
          declared: null,
          live: l?.content ?? null,
          file: l?.file ?? "",
          detail: r.detail,
        });
        continue;
      }
      const want = desiredBy.get(name);
      const have = liveBy.get(name);
      rows.push({
        name,
        state: !have ? "missing" : have.content === want?.content ? "in-sync" : "changed",
        declared: want?.content ?? null,
        live: have?.content ?? null,
        file: want?.file ?? have?.file ?? "",
        detail: null,
      });
    }
    const declaredNames = new Set(mine.map((r) => r.name));
    for (const l of live) {
      if (!declaredNames.has(l.name)) {
        rows.push({
          name: l.name,
          state: "extra",
          declared: null,
          live: l.content,
          file: l.file,
          detail: null,
        });
      }
    }
    return { rows: sorted(rows, (r) => r.name), live, desired, resolutions, revision };
  };

  const unknownRoutes = async (id: string): Promise<RouteRow[]> => {
    try {
      const { file } = await readDeclarations();
      return file.routes
        .filter((r) => r.proxy === id)
        .map((r) => ({
          name: r.name,
          state: "unknown" as const,
          declared: null,
          live: null,
          file: "",
          detail: null,
        }));
    } catch {
      return [];
    }
  };

  const serviceOfTarget = (target: string): string | null =>
    target.startsWith("service:") ? target.slice("service:".length) : null;

  // ---- records --------------------------------------------------------------------------------

  interface RecordRead {
    readonly rows: RecordRow[];
    readonly live: readonly DnsRecord[];
    readonly declared: DeclarationsFile["records"];
    readonly managedNow: ReadonlySet<string>;
    readonly revision: string | null;
  }

  const readRecords = async (id: string, inst: NetworkDnsInstance): Promise<RecordRead> => {
    const { file, revision } = await readDeclarations();
    const declared = file.records.filter((r) => r.dns === id);
    const managedNow = await loadManaged(id);
    const live = await inst.port.listLive(deadline());
    const liveBy = new Map(live.map((r) => [dnsKey(r), r]));
    const declaredKeys = new Set(declared.map(dnsKey));
    const rows: RecordRow[] = [];
    for (const d of declared) {
      const l = liveBy.get(dnsKey(d));
      let state: RecordRow["state"];
      if (!l) state = "missing";
      else if (l.value === d.value) state = "in-sync";
      else state = managedNow.has(dnsKey(d)) || d.adopt ? "changed" : "conflict";
      rows.push({ name: d.name, type: d.type, state, declared: d.value, live: l?.value ?? null });
    }
    for (const l of live) {
      if (declaredKeys.has(dnsKey(l))) continue;
      rows.push({
        name: l.name,
        type: l.type,
        state: managedNow.has(dnsKey(l)) ? "extra" : "unmanaged",
        declared: null,
        live: l.value,
      });
    }
    return {
      rows: sorted(rows, (r) => `${r.name} ${r.type}`),
      live,
      declared,
      managedNow,
      revision,
    };
  };

  const service: NetworkService = {
    serviceOf: (id) => proxyById.get(id)?.service ?? dnsById.get(id)?.service ?? null,
    proxyIds: () => [...proxyById.keys()],
    dnsIds: () => [...dnsById.keys()],

    async routes(proxy) {
      const ids = proxy === undefined ? [...proxyById.keys()] : [proxy];
      const rows: RouteRow[] = [];
      const sources: NetworkSource[] = [];
      for (const id of ids) {
        const inst = proxyById.get(id);
        if (!inst) throw new GateError("network.unknown_instance", `no proxy instance ${id}`);
        const adapter = inst.port.describe().adapter;
        try {
          const r = await readRoutes(id, inst);
          rows.push(...r.rows);
          sources.push(source("proxy", id, adapter, inst.service, null, r.revision));
        } catch (e) {
          rows.push(...(await unknownRoutes(id)));
          sources.push(
            source(
              "proxy",
              id,
              adapter,
              inst.service,
              e instanceof DeclarationsError ? "unparseable" : wordOf(e),
              null,
            ),
          );
        }
      }
      return { rows, sources };
    },

    async records(dns) {
      const ids = dns === undefined ? [...dnsById.keys()] : [dns];
      const rows: RecordRow[] = [];
      const sources: NetworkSource[] = [];
      for (const id of ids) {
        const inst = dnsById.get(id);
        if (!inst) throw new GateError("network.unknown_instance", `no DNS instance ${id}`);
        const adapter = inst.port.describe().adapter;
        try {
          const r = await readRecords(id, inst);
          rows.push(...r.rows);
          sources.push(source("dns", id, adapter, inst.service, null, r.revision));
        } catch (e) {
          try {
            const { file } = await readDeclarations();
            for (const d of file.records.filter((x) => x.dns === id)) {
              rows.push({
                name: d.name,
                type: d.type,
                state: "unknown",
                declared: d.value,
                live: null,
              });
            }
          } catch {
            // the declarations cannot be read either: the source says so
          }
          sources.push(
            source(
              "dns",
              id,
              adapter,
              inst.service,
              e instanceof DeclarationsError ? "unparseable" : wordOf(e),
              null,
            ),
          );
        }
      }
      return { rows, sources };
    },

    async routeBasis(proxy, allowEmpty = false) {
      const inst = proxyById.get(proxy);
      if (!inst) throw new GateError("network.unknown_instance", `no proxy instance ${proxy}`);
      let r: RouteRead;
      try {
        r = await readRoutes(proxy, inst);
      } catch (e) {
        if (e instanceof DeclarationsError) throw new GateError("precheck-failed", e.message);
        throw new GateError(
          "unreachable",
          `proxy ${proxy} cannot be read (${wordOf(e)}); try again`,
        );
      }
      const desiredBy = new Map(r.desired.map((f) => [f.name, f]));
      const liveBy = new Map(r.live.map((f) => [f.name, f]));
      const changes: RouteChange[] = [];
      const affected = new Set<string>();
      for (const row of r.rows) {
        if (row.state === "missing" || row.state === "changed") {
          const f = desiredBy.get(row.name);
          if (!f) continue;
          changes.push({
            op: row.state === "missing" ? "add" : "change",
            name: row.name,
            file: f.file,
            content: f.content,
          });
        } else if (row.state === "extra") {
          const f = liveBy.get(row.name);
          if (f) changes.push({ op: "remove", name: row.name, file: f.file, content: null });
        }
      }
      if (changes.length === 0 && !allowEmpty) {
        throw new GateError("routes.up_to_date", `every declared route of ${proxy} is in sync`);
      }
      for (const c of changes) {
        const res = r.resolutions.find((x) => x.route.name === c.name);
        const svc = res ? serviceOfTarget(res.route.target) : null;
        if (svc) affected.add(svc);
      }
      const diff = unifiedDiff(
        changes.map((c) => ({ path: c.file, content: liveBy.get(c.name)?.content ?? "" })),
        changes.map((c) => ({ path: c.file, content: c.content ?? "" })),
      );
      return {
        role: "proxy",
        instance: proxy,
        revision: r.revision,
        service: inst.service,
        planned: changes.map((c) => ({
          item: c.name,
          op: c.op,
          digest: digestOf(c.content ?? ""),
        })),
        previewText: redactSecrets(diff),
        liveHash: hashOf(sorted(r.live, (f) => f.name).flatMap((f) => [f.name, f.content])),
        desiredHash: hashOf(sorted(r.desired, (f) => f.name).flatMap((f) => [f.name, f.content])),
        affectedServices: [...affected].sort(),
        rows: r.rows,
        rendered: sorted(r.desired, (f) => f.name).map((f) => ({
          path: f.file,
          content: f.content,
        })),
      };
    },

    async recordBasis(dns, allowEmpty = false) {
      const inst = dnsById.get(dns);
      if (!inst) throw new GateError("network.unknown_instance", `no DNS instance ${dns}`);
      let r: RecordRead;
      try {
        r = await readRecords(dns, inst);
      } catch (e) {
        if (e instanceof DeclarationsError) throw new GateError("precheck-failed", e.message);
        throw new GateError("unreachable", `DNS ${dns} cannot be read (${wordOf(e)}); try again`);
      }
      const conflicts = r.rows.filter((x) => x.state === "conflict");
      if (conflicts.length > 0) {
        throw new GateError(
          "precheck-failed",
          `${conflicts.map((c) => `${c.name} ${c.type}`).join(", ")} already exist${conflicts.length === 1 ? "s" : ""} on ${dns} and ${conflicts.length === 1 ? "is" : "are"} not managed by infra-plane; set adopt: true in the declaration to take ${conflicts.length === 1 ? "it" : "them"} over`,
        );
      }
      const changes: DnsChange[] = [];
      for (const row of r.rows) {
        const d = r.declared.find((x) => x.name === row.name && x.type === row.type);
        if (row.state === "missing" && d) {
          changes.push({
            op: "add",
            name: row.name,
            type: row.type,
            value: d.value,
            previous: null,
            adopt: false,
          });
        } else if (row.state === "changed" && d) {
          changes.push({
            op: "change",
            name: row.name,
            type: row.type,
            value: d.value,
            previous: row.live,
            adopt: d.adopt && !r.managedNow.has(dnsKey(row)),
          });
        } else if (row.state === "extra") {
          changes.push({
            op: "remove",
            name: row.name,
            type: row.type,
            value: null,
            previous: row.live,
            adopt: false,
          });
        }
      }
      if (changes.length === 0 && !allowEmpty) {
        throw new GateError("dns.up_to_date", `every declared record of ${dns} is in sync`);
      }
      const table = changes
        .map((c) => [c.op, c.name, c.type, c.previous ?? "", c.value ?? ""].join("\t"))
        .join("\n");
      const affected = new Set<string>();
      const file = await readDeclarations().catch(() => null);
      for (const rt of file?.file.routes ?? []) {
        const svc = serviceOfTarget(rt.target);
        if (svc && rt.hosts.some((h) => changes.some((c) => c.name === h))) affected.add(svc);
      }
      const relevant = new Set([...r.declared.map(dnsKey), ...r.managedNow]);
      return {
        role: "dns",
        instance: dns,
        revision: r.revision,
        service: inst.service,
        planned: changes.map((c) => ({
          item: dnsKey(c),
          op: c.op,
          digest: digestOf(c.value ?? ""),
        })),
        previewText: redactSecrets(table),
        liveHash: hashOf(
          sorted(
            r.live.filter((x) => relevant.has(dnsKey(x))),
            dnsKey,
          ).map((x) => `${dnsKey(x)} ${x.value}`),
        ),
        desiredHash: hashOf(
          sorted(r.declared, dnsKey).map((x) => `${dnsKey(x)} ${x.value} ${x.adopt}`),
        ),
        affectedServices: [...affected].sort(),
        rows: r.rows,
      };
    },

    async runSync(input) {
      const startedAt = clock().toISOString();
      const action = input.role === "proxy" ? "route.sync" : "dns.sync";
      let revision: string | null = null;
      let changes: NetworkSyncChange[] = [];
      let outcome: SyncOutcome["outcome"] = "failed";
      let message = "";
      try {
        const basis =
          input.role === "proxy"
            ? await service.routeBasis(input.instance, true)
            : await service.recordBasis(input.instance, true);
        revision = basis.revision;
        const same =
          basis.planned.length === input.planned.length &&
          basis.planned.every((p, i) => {
            const q = input.planned[i];
            return q !== undefined && p.item === q.item && p.op === q.op && p.digest === q.digest;
          });
        if (!same) {
          message = "the changes differ from the ones previewed; nothing was written";
          changes = input.planned.map((p) => ({
            item: p.item,
            op: p.op,
            ok: false,
            errorWord: "conflict" as const,
          }));
        } else if (input.role === "proxy") {
          const inst = proxyById.get(input.instance);
          if (!inst) throw new GateError("network.unknown_instance", "the proxy is gone");
          const fresh = await readRoutes(input.instance, inst);
          const desiredBy = new Map(fresh.desired.map((f) => [f.name, f]));
          const liveBy = new Map(fresh.live.map((f) => [f.name, f]));
          const routeChanges: RouteChange[] = input.planned.map((p) => {
            if (p.op === "remove") {
              return {
                op: "remove",
                name: p.item,
                file: liveBy.get(p.item)?.file ?? "",
                content: null,
              };
            }
            const f = desiredBy.get(p.item);
            return { op: p.op, name: p.item, file: f?.file ?? "", content: f?.content ?? null };
          });
          const results = await inst.port.apply(routeChanges, input.deadline);
          changes = results.map((r) => ({
            item: r.item,
            op: r.op,
            ok: r.ok,
            errorWord: r.errorWord,
          }));
        } else {
          const inst = dnsById.get(input.instance);
          if (!inst) throw new GateError("network.unknown_instance", "the DNS instance is gone");
          const fresh = await readRecords(input.instance, inst);
          const dnsChanges: DnsChange[] = input.planned.map((p) => {
            const row = fresh.rows.find((x) => `${x.name} ${x.type}` === p.item);
            const d = fresh.declared.find((x) => dnsKey(x) === p.item);
            const type = (row?.type ?? "A") as DnsChange["type"];
            return {
              op: p.op,
              name: row?.name ?? p.item.split(" ")[0] ?? "",
              type,
              value: p.op === "remove" ? null : (d?.value ?? null),
              previous: p.op === "add" ? null : (row?.live ?? null),
              adopt: p.op === "change" && !!d?.adopt && !fresh.managedNow.has(p.item),
            };
          });
          const results = await inst.port.apply(dnsChanges, input.deadline);
          changes = results.map((r) => ({
            item: r.item,
            op: r.op,
            ok: r.ok,
            errorWord: r.errorWord,
          }));
          const names = await loadManaged(input.instance);
          for (const [i, r] of results.entries()) {
            const c = dnsChanges[i];
            if (!r.ok || !c) continue;
            if (c.op === "remove") names.delete(r.item);
            else names.add(r.item);
          }
          await saveManaged(input.instance, names);
        }
        if (changes.length > 0 && changes.every((c) => c.ok)) {
          // Read back: every previewed item must now read as declared.
          try {
            const after = (
              input.role === "proxy"
                ? await service.routeBasis(input.instance, true)
                : await service.recordBasis(input.instance, true)
            ).planned.map((p) => p.item);
            if (after.length === 0) {
              outcome = "succeeded";
              message = `${changes.length} item${changes.length === 1 ? "" : "s"} written; every declared item reads in sync`;
            } else {
              outcome = "failed";
              message = `written, but ${after.join(", ")} still differ${after.length === 1 ? "s" : ""} from the declaration`;
            }
          } catch {
            outcome = "unknown";
            message = "applied, but the read-back failed";
          }
        } else if (message === "") {
          const failed = changes.filter((c) => !c.ok);
          message = `${failed.map((c) => `${c.item} (${c.errorWord ?? "failed"})`).join(", ")} not written`;
          outcome = "failed";
        }
      } catch (e) {
        const word = wordOf(e);
        message = e instanceof GateError ? e.message : `the sync did not run (${word})`;
        outcome = isNetworkError(e, "timeout") ? "unknown" : "failed";
        if (changes.length === 0) {
          changes = input.planned.map((p) => ({
            item: p.item,
            op: p.op,
            ok: false,
            errorWord: word,
          }));
        }
      }
      const finishedAt = clock().toISOString();
      const rec: SyncRecord = {
        id: newId("network-sync"),
        version: 1,
        createdAt: new Date(startedAt),
        planId: input.planId,
        action,
        instance: input.instance,
        revision,
        changes,
        outcome,
        startedAt,
        finishedAt,
      };
      try {
        await store.put("network-sync", rec);
      } catch {
        // the plan outcome still holds the result
      }
      return { outcome, message: redactSecrets(message).slice(0, 500), changes };
    },

    managedKeys: (dns) => [...(managed.get(dns) ?? [])],

    async drift() {
      const out: InstanceDrift[] = [];
      const count = (rows: readonly { state: string }[]) => ({
        changed: rows.filter((r) => r.state === "changed").length,
        missing: rows.filter((r) => r.state === "missing").length,
        extra: rows.filter((r) => r.state === "extra").length,
      });
      for (const [id, inst] of proxyById) {
        try {
          const c = count((await readRoutes(id, inst)).rows);
          if (c.changed + c.missing + c.extra > 0) {
            out.push({ instance: id, kind: "proxy", service: inst.service, ...c });
          }
        } catch {
          // an unreadable instance is not drift
        }
      }
      for (const [id, inst] of dnsById) {
        try {
          const c = count((await readRecords(id, inst)).rows);
          if (c.changed + c.missing + c.extra > 0) {
            out.push({ instance: id, kind: "dns", service: inst.service, ...c });
          }
        } catch {
          // an unreadable instance is not drift
        }
      }
      return out;
    },

    async history(limit = 100) {
      const res = await store.query<SyncRecord>("network-sync", {}, { limit });
      return [...res.items].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
    },
  };
  return service;
};
