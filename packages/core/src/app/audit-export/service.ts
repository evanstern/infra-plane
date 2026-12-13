// The audit export service (spec 123, ADR-0111): the push settings, the push job and the download
// range. The settings layer the app's `audit-export` record over the file of IP_AUDIT_EXPORT_FILE
// the way host access layers `host-access` records over the hosts file (spec 064, ADR-0043): the
// record overrides the file's fields, is never written back, and a reset drops it. The store has
// no delete, so a reset writes a tombstone.
//
// The job reads audit rows past a stored cursor (an `audit-export-state` record), projects them to
// spans (audit-spans.ts), and sends them through the exporter port, at least once and in seq
// order. A trace is held until its newest row is older than the settle window, so a turn leaves as
// one trace; rows are never skipped for a held trace (the cursor stops below it). The cursor moves
// only after the collector accepts a batch. Every time comes from the injected clock.
import {
  AUDIT_EXPORT_MAX_ROWS,
  type AuditExportConfig,
  type AuditExportContent,
  type AuditExportFields,
  type AuditExportHeader,
  type AuditExportOrigin,
  type AuditExportStateView,
  type AuditExportStatus,
  type AuditExportView,
  auditExportConfigSchema,
  auditExportFieldsSchema,
} from "@infra-plane/contracts";
import { type Actor, type AuditEntry, actorKeyOf } from "../../domain/audit.js";
import { GateError } from "../../domain/plan.js";
import { redactSecrets } from "../../domain/redact.js";
import {
  AUDIT_SEMCONV_VERSION,
  type AuditSpanExporterPort,
} from "../../ports/audit-span-exporter.js";
import { isPortError } from "../../ports/errors.js";
import type { RecordStorePort, StoredRecord } from "../../ports/record-store.js";
import { type ProjectedTrace, type ProjectOptions, projectTraces } from "../audit-spans.js";
import { readAuditRange } from "./range.js";

/** The stored form of an app override. `removed` marks a reset (the store cannot delete). */
export interface AuditExportRecord extends StoredRecord {
  readonly fields: AuditExportFields;
  readonly removed: boolean;
  readonly updatedAt: string;
  readonly updatedBy: string;
}

/** The push cursor and the last outcome, one record. */
export interface AuditExportStateRecord extends StoredRecord {
  readonly cursorSeq: number | null;
  readonly cursorAt: string | null;
  readonly lastPushAt: string | null;
  readonly exportedRows: number;
  readonly lastError: string | null;
  readonly lastErrorAt: string | null;
  readonly lastRunAt: string | null;
}

/** Builds the exporter for the effective settings; the wiring picks the adapter. */
export type AuditExporterBuilder = (config: AuditExportConfig) => AuditSpanExporterPort;

export type AuditExportRunOutcome =
  /** Off, incomplete or disabled: nothing was read. */
  | "off"
  /** Not due yet (the interval has not passed). */
  | "waiting"
  /** The first run set the cursor at the newest row; nothing was sent. */
  | "initialised"
  /** No settled rows past the cursor. */
  | "idle"
  | "pushed"
  | "failed";

export interface AuditExportRunResult {
  readonly outcome: AuditExportRunOutcome;
  readonly rows: number;
  readonly spans: number;
  readonly batches: number;
  /** Rows held back because their trace is inside the settle window. */
  readonly held: number;
}

export interface AuditExportService {
  /** Re-reads the settings record. Start-up awaits it once. */
  refresh(): Promise<void>;
  status(): Promise<AuditExportView>;
  /** Operator only. `expectedVersion` null creates; a number must match the stored version. */
  set(
    actor: Actor,
    fields: AuditExportFields,
    expectedVersion: number | null,
  ): Promise<AuditExportView>;
  /** Operator only. Drops the app's record; the file's settings stand. */
  reset(
    actor: Actor,
    expectedVersion?: number | null,
  ): Promise<{ removed: AuditExportFields; settings: AuditExportView }>;
  /** True when the file or the app holds settings; only then is `audit_export_status` offered to agents. */
  configured(): boolean;
  /** Runs the job when it is due (never throws); `force` ignores the interval. */
  tick(force?: boolean): Promise<AuditExportRunResult>;
  /** The projection options the download and the push share (the content switch). */
  projectOptions(): ProjectOptions;
  /** The `service.name` the spans are exported under. */
  resourceName(): string;
}

export interface AuditExportServiceOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  /** The file's settings (the baseline), already schema-checked; null when no file is set. */
  readonly file?: AuditExportConfig | null;
  readonly content: AuditExportContent;
  readonly build: AuditExporterBuilder;
  /** True when a header's secret reference resolves now; the value never leaves the wiring. */
  readonly headerSet: (header: AuditExportHeader) => boolean;
  /** Longest wait for one batch. Default 30 seconds. */
  readonly batchTimeoutMs?: number;
}

const SETTINGS_ID = "settings";
const STATE_ID = "cursor";
/** Batches one run sends at most; the next run carries on. */
const MAX_BATCHES_PER_RUN = 20;
/** Rows one run reads at most. */
const MAX_ROWS_PER_RUN = 20_000;

const conflict = (): GateError =>
  new GateError(
    "audit_export.conflict",
    "The audit export settings changed; reload and try again.",
  );
const invalid = (paths: string[]): GateError =>
  new GateError("audit_export.invalid", `invalid audit export settings: ${paths.join(", ")}`);

const safe = (message: string): string => redactSecrets(message).slice(0, 300);

const present = (f: AuditExportFields): boolean => Object.keys(f).length > 0;

const clean = (f: AuditExportFields): AuditExportFields =>
  Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined)) as AuditExportFields;

/** The file's settings with the app's fields over them; the schema fills the defaults. */
export const mergeAuditExport = (
  file: AuditExportConfig | null | undefined,
  fields: AuditExportFields,
): Record<string, unknown> => ({ ...(file ?? {}), ...clean(fields) });

const referenceOf = (h: AuditExportHeader): string =>
  h.env !== undefined ? `env:${h.env}` : `file:${h.file}`;

const atOf = (e: AuditEntry): Date => (e.at instanceof Date ? e.at : new Date(e.at));

export const createAuditExportService = (opts: AuditExportServiceOptions): AuditExportService => {
  const { store, clock } = opts;
  let record: AuditExportRecord | undefined;
  let running = false;
  let exporter: { key: string; port: AuditSpanExporterPort } | null = null;

  const effective = (): {
    origin: AuditExportOrigin;
    fields: AuditExportFields;
    parsed: ReturnType<typeof auditExportConfigSchema.safeParse>;
  } => {
    const live = record && !record.removed ? record : undefined;
    const origin: AuditExportOrigin = live ? "app" : opts.file ? "file" : "none";
    const parsed = auditExportConfigSchema.safeParse(
      mergeAuditExport(opts.file, live?.fields ?? {}),
    );
    return { origin, fields: live?.fields ?? {}, parsed };
  };

  const loadRecord = async (): Promise<void> => {
    record = (await store.get<AuditExportRecord>("audit-export", SETTINGS_ID)) ?? undefined;
  };

  const loadState = (): Promise<AuditExportStateRecord | null> =>
    store.get<AuditExportStateRecord>("audit-export-state", STATE_ID);

  const saveState = async (
    prev: AuditExportStateRecord | null,
    patch: Partial<Omit<AuditExportStateRecord, "id" | "version" | "createdAt">>,
  ): Promise<AuditExportStateRecord> => {
    const now = clock();
    const next: AuditExportStateRecord = {
      cursorSeq: null,
      cursorAt: null,
      lastPushAt: null,
      exportedRows: 0,
      lastError: null,
      lastErrorAt: null,
      lastRunAt: null,
      ...(prev ?? {}),
      ...patch,
      id: STATE_ID,
      version: prev ? prev.version + 1 : 1,
      createdAt: prev?.createdAt ?? now,
    };
    if (prev) await store.compareAndSet("audit-export-state", STATE_ID, prev.version, next);
    else await store.put("audit-export-state", next);
    return next;
  };

  const stateView = (s: AuditExportStateRecord | null): AuditExportStateView => ({
    cursorSeq: s?.cursorSeq ?? null,
    lastPushAt: s?.lastPushAt ?? null,
    exportedRows: s?.exportedRows ?? 0,
    lastError: s?.lastError ?? null,
    lastErrorAt: s?.lastErrorAt ?? null,
    lastRunAt: s?.lastRunAt ?? null,
  });

  const view = async (): Promise<AuditExportView> => {
    const { origin, fields, parsed } = effective();
    const state = await loadState();
    const cfg = parsed.success ? parsed.data : null;
    const problems =
      origin === "none"
        ? []
        : parsed.success
          ? []
          : [
              ...new Set(
                parsed.error.issues.map((i) => `${i.path.join(".") || "(settings)"}: ${i.message}`),
              ),
            ];
    const enabled = cfg?.enabled ?? false;
    const live = enabled && problems.length === 0 && origin !== "none";
    const status: AuditExportStatus = !live
      ? "off"
      : state?.lastError
        ? "error"
        : state?.lastPushAt
          ? "ok"
          : "idle";
    return {
      status,
      origin,
      enabled,
      adapter: cfg?.adapter ?? null,
      endpoint: cfg?.endpoint ?? null,
      headers: (cfg?.headers ?? []).map((h) => ({
        name: h.name,
        reference: referenceOf(h),
        set: opts.headerSet(h),
      })),
      serviceName: cfg?.serviceName ?? "infra-plane",
      intervalSec: cfg?.intervalSec ?? 60,
      settleSec: cfg?.settleSec ?? 120,
      batchRows: cfg?.batchRows ?? 500,
      backfill: cfg?.backfill ?? false,
      content: opts.content,
      problems,
      state: stateView(state),
      recordVersion: record && !record.removed ? record.version : null,
      overrides: fields,
      semconvVersion: AUDIT_SEMCONV_VERSION,
      downloadMaxRows: AUDIT_EXPORT_MAX_ROWS,
    };
  };

  const guard = (actor: Actor): void => {
    if (actor.kind !== "operator") {
      throw new GateError("not-operator", "only an operator can change the audit export settings");
    }
  };

  const write = async (
    actor: Actor,
    fields: AuditExportFields,
    checkVersion: number | null | undefined,
  ): Promise<void> => {
    await loadRecord();
    const liveRec = record && !record.removed ? record : undefined;
    if (checkVersion !== undefined && (liveRec?.version ?? null) !== checkVersion) throw conflict();
    const now = clock();
    const existing = record;
    const next: AuditExportRecord = {
      id: SETTINGS_ID,
      version: existing ? existing.version + 1 : 1,
      createdAt: existing?.createdAt ?? now,
      fields,
      removed: !present(fields),
      updatedAt: now.toISOString(),
      updatedBy: actorKeyOf(actor),
    };
    try {
      if (existing) await store.compareAndSet("audit-export", SETTINGS_ID, existing.version, next);
      else await store.put("audit-export", next);
    } catch (err) {
      if (isPortError(err, "Exists") || isPortError(err, "VersionConflict")) throw conflict();
      throw err;
    }
    record = next;
  };

  const exporterFor = (cfg: AuditExportConfig): AuditSpanExporterPort => {
    const key = JSON.stringify(cfg);
    if (exporter?.key !== key) exporter = { key, port: opts.build(cfg) };
    return exporter.port;
  };

  /** Settled traces first in seq order; rows of a trace inside the window hold everything after. */
  const splitSettled = (
    traces: readonly ProjectedTrace[],
    now: Date,
    settleMs: number,
  ): { ready: ProjectedTrace[]; held: number; holdSeq: number } => {
    let holdSeq = Number.POSITIVE_INFINITY;
    let held = 0;
    for (const t of traces) {
      const newest = Math.max(...t.rows.map((r) => atOf(r).getTime()));
      if (now.getTime() - newest < settleMs) {
        held += t.rows.length;
        holdSeq = Math.min(holdSeq, ...t.rows.map((r) => r.seq));
      }
    }
    const ready = traces
      .map((t) => ({ ...t, rows: t.rows.filter((r) => r.seq < holdSeq) }))
      .filter(
        (t) =>
          t.rows.length > 0 &&
          Math.max(...t.rows.map((r) => atOf(r).getTime())) <= now.getTime() - settleMs,
      );
    return { ready, held, holdSeq };
  };

  const run = async (force: boolean): Promise<AuditExportRunResult> => {
    const none = (outcome: AuditExportRunOutcome): AuditExportRunResult => ({
      outcome,
      rows: 0,
      spans: 0,
      batches: 0,
      held: 0,
    });
    await loadRecord();
    const { parsed, origin } = effective();
    if (origin === "none" || !parsed.success || !parsed.data.enabled) return none("off");
    const cfg = parsed.data;
    const now = clock();
    let state = await loadState();
    if (
      !force &&
      state?.lastRunAt &&
      now.getTime() - new Date(state.lastRunAt).getTime() < cfg.intervalSec * 1000
    ) {
      return none("waiting");
    }

    if (state === null || state.cursorSeq === null) {
      // First run: start after the newest row, unless the settings ask for the whole log.
      if (!cfg.backfill) {
        const head = await readAuditRange(store, {}, 1);
        const newest = head.entries[head.entries.length - 1];
        state = await saveState(state, {
          cursorSeq: newest ? newest.seq : -1,
          cursorAt: newest ? atOf(newest).toISOString() : null,
          lastRunAt: now.toISOString(),
        });
        return none("initialised");
      }
      state = await saveState(state, { cursorSeq: -1, cursorAt: null });
    }
    const cursorSeq = state.cursorSeq ?? -1;
    const cursorAt = state.cursorAt ? new Date(state.cursorAt) : null;

    const read = await readAuditRange(
      store,
      {
        afterSeq: cursorSeq,
        // Seq is dense, so this bounds one run's read below the limit: it is never truncated.
        toSeq: cursorSeq + MAX_ROWS_PER_RUN,
        ...(cursorAt ? { filter: { from: cursorAt } } : {}),
      },
      MAX_ROWS_PER_RUN + 1,
    );
    const rows = read.entries;
    const traces = projectTraces(rows, projectOptions());
    const { ready, held } = splitSettled(traces, now, cfg.settleSec * 1000);
    const exportable = ready.flatMap((t) => t.rows).length;
    if (exportable === 0) {
      state = await saveState(state, { lastRunAt: now.toISOString() });
      return { ...none("idle"), held };
    }

    // Batches of whole traces, in order of each trace's first row.
    const ordered = [...ready].sort((a, b) => (a.rows[0]?.seq ?? 0) - (b.rows[0]?.seq ?? 0));
    const batches: ProjectedTrace[][] = [];
    let current: ProjectedTrace[] = [];
    let count = 0;
    for (const t of ordered) {
      if (current.length > 0 && count + t.rows.length > cfg.batchRows) {
        batches.push(current);
        current = [];
        count = 0;
      }
      current.push(t);
      count += t.rows.length;
    }
    if (current.length > 0) batches.push(current);

    const port = exporterFor(cfg);
    let sentRows = 0;
    let sentSpans = 0;
    let sentBatches = 0;
    let failure: string | null = null;
    for (const [i, batch] of batches.slice(0, MAX_BATCHES_PER_RUN).entries()) {
      const spans = batch.flatMap((t) => [...t.spans]);
      const deadline = new Date(clock().getTime() + (opts.batchTimeoutMs ?? 30_000));
      let out: Awaited<ReturnType<AuditSpanExporterPort["export"]>>;
      try {
        out = await port.export(spans, deadline);
      } catch (err) {
        out = {
          ok: false,
          error: err instanceof Error ? err.message : "the exporter failed",
          retryable: true,
        };
      }
      if (!out.ok) {
        failure = safe(out.error);
        break;
      }
      sentBatches += 1;
      sentSpans += spans.length;
      const batchRows = batch.flatMap((t) => t.rows);
      sentRows += batchRows.length;
      // The cursor stops below the oldest row not yet sent, so an interleaved row is never skipped.
      const remaining = batches
        .slice(i + 1)
        .flatMap((b) => b.flatMap((t) => t.rows))
        .map((r) => r.seq);
      const sentMax = Math.max(...batchRows.map((r) => r.seq));
      const upTo = remaining.length > 0 ? Math.min(sentMax, Math.min(...remaining) - 1) : sentMax;
      const nextSeq = Math.max(cursorSeq, state.cursorSeq ?? -1, upTo);
      const at = rows.find((r) => r.seq === nextSeq);
      state = await saveState(state, {
        cursorSeq: nextSeq,
        ...(at ? { cursorAt: atOf(at).toISOString() } : {}),
        lastPushAt: clock().toISOString(),
        exportedRows: state.exportedRows + batchRows.length,
        lastError: null,
        lastErrorAt: null,
        lastRunAt: now.toISOString(),
      });
    }
    if (failure !== null) {
      await saveState(state, {
        lastError: failure,
        lastErrorAt: clock().toISOString(),
        lastRunAt: now.toISOString(),
      });
      return { outcome: "failed", rows: sentRows, spans: sentSpans, batches: sentBatches, held };
    }
    return { outcome: "pushed", rows: sentRows, spans: sentSpans, batches: sentBatches, held };
  };

  const projectOptions = (): ProjectOptions => ({ includeArgs: opts.content === "args" });

  return {
    refresh: loadRecord,
    status: async () => {
      await loadRecord();
      return view();
    },
    async set(actor, fields, expectedVersion) {
      guard(actor);
      const parsed = auditExportFieldsSchema.safeParse(fields);
      if (!parsed.success) {
        throw invalid([
          ...new Set(parsed.error.issues.map((i) => i.path.map(String).join(".") || "(fields)")),
        ]);
      }
      const next = clean(parsed.data);
      // The result must be complete, whatever the file supplies.
      const complete = auditExportConfigSchema.safeParse(mergeAuditExport(opts.file, next));
      if (!complete.success) {
        throw invalid([
          ...new Set(complete.error.issues.map((i) => i.path.join(".") || "(settings)")),
        ]);
      }
      await write(actor, next, expectedVersion);
      return view();
    },
    async reset(actor, expectedVersion) {
      guard(actor);
      await loadRecord();
      const liveRec = record && !record.removed ? record : undefined;
      const removed = liveRec?.fields ?? {};
      if (!record) return { removed, settings: await view() };
      await write(actor, {}, expectedVersion);
      return { removed, settings: await view() };
    },
    configured: () => effective().origin !== "none",
    async tick(force = false) {
      if (running) return { outcome: "waiting", rows: 0, spans: 0, batches: 0, held: 0 };
      running = true;
      try {
        return await run(force);
      } catch (err) {
        // A store or projection failure must not stop the ticker; the next tick tries again.
        const message = safe(err instanceof Error ? err.message : "the audit export failed");
        try {
          await saveState(await loadState(), {
            lastError: message,
            lastErrorAt: clock().toISOString(),
            lastRunAt: clock().toISOString(),
          });
        } catch {
          // The record store is the thing that failed; there is nowhere to write it.
        }
        return { outcome: "failed", rows: 0, spans: 0, batches: 0, held: 0 };
      } finally {
        running = false;
      }
    },
    projectOptions,
    resourceName: () => {
      const { parsed } = effective();
      return parsed.success ? parsed.data.serviceName : "infra-plane";
    },
  };
};
