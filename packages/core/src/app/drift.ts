// The drift service (spec 056 FR-004): reads every configured desired-state source, joins them with
// the runtime inventory per stack, and serves the report, one stack's row and the catalog facts that
// live state contradicts. It stores nothing. Sources are re-read after a ttl; the join is redone
// whenever the runtime has read again, so the report carries the runtime's own read time.
import type { DriftReport, FactDisagreement, StackDrift } from "@infra-plane/contracts";
import { redactSecrets } from "../domain/redact.js";
import type { DesiredStateDescription, DesiredStatePort } from "../ports/desired-state.js";
import { isPortError } from "../ports/errors.js";
import type { Workload } from "../ports/workload-runtime.js";
import type { CatalogService } from "./catalog.js";
import { joinDrift, type RunningHost, type RunningView, type SourceRead } from "./drift-join.js";
import type { RuntimeInventoryService } from "./runtime-inventory.js";

export interface DriftService {
  /** The configured sources, without reading them. */
  sources(): readonly DesiredStateDescription[];
  /** Every stack known to any source or the runtime, worst first. Never throws for a bad source. */
  report(): Promise<DriftReport>;
  /** One stack's row; null when no source and no runtime host knows it. */
  stack(host: string, stack: string): Promise<StackDrift | null>;
  /** The facts of one service's catalog entry that live state contradicts; empty when none. */
  disagreements(service: string): Promise<FactDisagreement[]>;
}

export interface DriftServiceOptions {
  readonly sources: readonly DesiredStatePort[];
  /** Absent: the Running column is absent and the report lists declared stacks only. */
  readonly runtime?: Pick<RuntimeInventoryService, "hosts" | "stack">;
  /**
   * The catalog service, as a function because the catalog may be built after the drift service.
   * Absent: no fact can disagree.
   */
  readonly catalog?: () => Pick<CatalogService, "get"> | undefined;
  readonly clock: () => Date;
  /** How long one read of the sources stays fresh. Default 15 000 ms. */
  readonly ttlMs?: number;
}

const errText = (e: unknown): string =>
  redactSecrets(e instanceof Error ? e.message : String(e)).slice(0, 300);

export const createDriftService = (opts: DriftServiceOptions): DriftService => {
  const ttlMs = opts.ttlMs ?? 15_000;
  const ports = [...opts.sources];
  const descs = ports.map((p) => p.describe());
  const seen = new Set<string>();
  for (const d of descs) {
    if (seen.has(d.id)) throw new Error(`duplicate desired-state source id: ${d.id}`);
    seen.add(d.id);
  }

  let reads: SourceRead[] | null = null;
  let readsFresh = 0;
  let readsInflight: Promise<SourceRead[]> | null = null;
  let cached: { signature: string; report: DriftReport } | null = null;

  const readSources = async (): Promise<SourceRead[]> => {
    const at = opts.clock();
    return Promise.all(
      ports.map(async (port, i): Promise<SourceRead> => {
        const desc = descs[i] as DesiredStateDescription;
        try {
          const l = await port.list();
          return { desc, stacks: l.stacks, issues: l.issues, failed: null, readAt: at };
        } catch (err) {
          if (!isPortError(err)) throw err;
          return { desc, stacks: [], issues: [], failed: errText(err), readAt: at };
        }
      }),
    );
  };

  const currentReads = async (): Promise<SourceRead[]> => {
    if (reads && opts.clock().getTime() < readsFresh) return reads;
    readsInflight ??= readSources()
      .then((r) => {
        reads = r;
        readsFresh = opts.clock().getTime() + ttlMs;
        // The sources changed: whatever was joined from the old read is stale.
        cached = null;
        return r;
      })
      .finally(() => {
        readsInflight = null;
      });
    return readsInflight;
  };

  /** The runtime as the join reads it, with a signature that changes whenever a host read again. */
  const runningNow = (): { view: RunningView | null; signature: string; readAt: Date | null } => {
    if (!opts.runtime) return { view: null, signature: "none", readAt: null };
    const view = new Map<string, RunningHost>();
    const parts: string[] = [];
    let latest: Date | null = null;
    for (const h of opts.runtime.hosts()) {
      parts.push(`${h.name}:${h.reachable ? 1 : 0}:${h.readAt?.getTime() ?? "-"}`);
      if (h.readAt && (!latest || h.readAt > latest)) latest = h.readAt;
      const stacks = new Map<string, readonly Workload[]>();
      if (h.reachable) {
        for (const s of h.stacks) {
          const detail = opts.runtime.stack(h.name, s.name);
          if (detail) stacks.set(s.name, detail.workloads);
        }
      }
      view.set(h.name, { reachable: h.reachable, stacks });
    }
    return { view, signature: parts.join("|"), readAt: latest };
  };

  const report = async (): Promise<DriftReport> => {
    const r = await currentReads();
    const { view, signature, readAt } = runningNow();
    if (cached && cached.signature === signature) return cached.report;
    const out = joinDrift(r, view, readAt ?? opts.clock());
    cached = { signature, report: out };
    return out;
  };

  const stackOf = async (host: string, stack: string): Promise<StackDrift | null> =>
    (await report()).stacks.find((s) => s.host === host && s.stack === stack) ?? null;

  return {
    sources: () => descs,
    report,
    stack: stackOf,

    async disagreements(service) {
      const catalog = opts.catalog?.();
      if (!catalog || !opts.runtime) return [];
      const entry = await catalog.get(service);
      const placement = entry?.placement;
      if (!placement || !("stack" in placement)) return [];
      const slash = placement.stack.indexOf("/");
      if (slash <= 0) return [];
      const host = placement.stack.slice(0, slash);
      const stack = placement.stack.slice(slash + 1);
      const rep = await report();
      const hostSnap = opts.runtime.hosts().find((h) => h.name === host);
      // A host that cannot be read says nothing about the fact.
      if (!hostSnap?.reachable) return [];
      const out: FactDisagreement[] = [];
      const here = opts.runtime.stack(host, stack)?.workloads ?? [];
      if (!here.some((w) => w.state === "running")) {
        const elsewhere = opts.runtime
          .hosts()
          .filter((h) => h.reachable && h.name !== host)
          .filter((h) =>
            (opts.runtime?.stack(h.name, stack)?.workloads ?? []).some(
              (w) => w.state === "running",
            ),
          )
          .map((h) => h.name);
        out.push({
          service,
          fact: "placement",
          stated: placement.stack,
          live: elsewhere.length > 0 ? `running on ${elsewhere.join(", ")}` : "not running",
        });
      }
      const row = rep.stacks.find((s) => s.host === host && s.stack === stack);
      for (const f of row?.findings ?? []) {
        if (f.kind !== "image-differs" || f.unit === null) continue;
        out.push({
          service,
          fact: "image",
          stated: `${f.unit}: ${f.declared ?? ""}`,
          live: `${f.unit}: ${f.actual ?? ""}`,
        });
      }
      return out;
    },
  };
};
