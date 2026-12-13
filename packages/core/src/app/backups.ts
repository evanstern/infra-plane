// Backup service (spec 030, research R7): one shared poll of every backup source, a cache of each
// source's last good read, restore proofs joined to subjects, and change events for subscribers.
// Modeled on the inventory service. `state()` is computed from the cache on every call, so
// overdue flags, the inventory and the clock are always current; events fire only when the
// served state differs from the last one served.

import type { Actor } from "../domain/audit.js";
import {
  type Backup,
  buildSubjects,
  compareSubjectStates,
  computeSubjectState,
  parseSubjectKey,
  type Subject,
  type SubjectJob,
  type SubjectState,
  type SubjectsConfig,
} from "../domain/backups.js";
import { GateError } from "../domain/plan.js";
import { redactSecrets } from "../domain/redact.js";
import {
  asDate,
  buildDrillProof,
  buildRestoreProof,
  type RecordProofInput,
  type RestoreProof,
  validateProofInput,
} from "../domain/restore-proof.js";
import type { BackupJobsReport, BackupSourcePort, SubjectKey } from "../ports/backup-source.js";
import { isPortError } from "../ports/errors.js";
import type { RecordStorePort } from "../ports/record-store.js";
import type { InventoryService } from "./inventory.js";

/** A proof as served: `backupGone` is computed when read and never stored (FR-020). */
export type ServedProof = RestoreProof & { readonly backupGone: boolean };

export interface SourceState {
  readonly name: string;
  readonly kind: "hypervisor" | "archive";
  readonly reachable: boolean;
  /** Last successful read; null when the source has never been read. */
  readonly lastReadAt: Date | null;
  /** The last failure; null while the source reads well. */
  readonly error: string | null;
  /** Spec 109: the source reports scheduled jobs and they have been read at least once. */
  readonly schedules?: boolean;
}

export interface BackupState {
  readonly sources: readonly SourceState[];
  /** Flagged subjects first, most severe first. */
  readonly subjects: readonly SubjectState<ServedProof>[];
  /** Latest successful read across sources; null before the first one. */
  readonly readAt: Date | null;
}

export interface SubjectDetail {
  readonly subject: Subject;
  readonly state: SubjectState<ServedProof>;
  /** Newest first, at most 20. */
  readonly recent: readonly Backup[];
  /** Every proof of the subject, newest first. */
  readonly proofs: readonly ServedProof[];
}

/** Every backup the cache holds, for the timeline; and the sources that could not be read. */
export interface BackupRuns {
  /** Newest first (`at` descending, then source name and id). */
  readonly runs: readonly Backup[];
  /** Configured sources whose last read failed, or that have not been read yet. */
  readonly unreachable: readonly string[];
}

export type BackupListener = (state: BackupState) => void;

export interface BackupService {
  /** Starts the poll loop (and an immediate first poll). Idempotent. */
  start(): void;
  /** Stops the loop. Subscribers stay registered. */
  stop(): void;
  /** The cached state; never reads a source. */
  state(): BackupState;
  /** Every cached backup, newest first, and the sources that are down; never reads a source. */
  runs(): BackupRuns;
  /** Throws GateError bad-input (bad key), not-found (no such subject), unreachable (store). */
  subject(key: string): Promise<SubjectDetail>;
  /** Called with the full state whenever it changes. Returns the unsubscribe function. */
  subscribe(listener: BackupListener): () => void;
  /** Polls every source now (joining a poll in flight) and resolves when the cache is updated. */
  refreshNow(): Promise<void>;
  /**
   * Operator only (not-operator). The backup must exist now at the named source for this
   * subject (bad-input); a source that cannot be read gives unreachable. Appends one record.
   */
  recordProof(actor: Actor, key: string, input: RecordProofInput): Promise<RestoreProof>;
  /**
   * Records the proof a restore drill wrote (spec 049): author `{kind: "drill", planId}`. Not an
   * operator call: the operator approved the drill's plan. The same checks apply (the backup must
   * exist now at the source and be a successful one).
   */
  recordDrillProof(planId: string, key: string, input: RecordProofInput): Promise<RestoreProof>;
}

export interface BackupServiceOptions {
  readonly sources: readonly BackupSourcePort[];
  readonly inventory: InventoryService;
  /** The declared list; pass DEFAULT_SUBJECTS_CONFIG when none is configured. */
  readonly subjectsConfig: SubjectsConfig;
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  /** Poll interval in seconds. Default 300. */
  readonly refreshSec?: number;
  /** A newest passed proof older than this many days flags "proof stale". Default 180. */
  readonly proofMaxAgeDays?: number;
  /** Deadline handed to each source's listBackups and listJobs. Default 30 s. */
  readonly sourceDeadlineMs?: number;
  readonly setTimer?: (fn: () => void, ms: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
}

interface Runtime {
  readonly source: BackupSourcePort;
  backups: Backup[];
  reachable: boolean;
  lastReadAt: Date | null;
  error: string | null;
  /** Spec 109: the last good jobs read; null until one succeeds, and kept when a read fails. */
  jobs: BackupJobsReport | null;
}

const PROOF_PAGE = 200;
const MAX_PROOF_PAGES = 100;

const errText = (e: unknown): string =>
  redactSecrets(e instanceof Error ? e.message : String(e)).slice(0, 500);

export const createBackupService = (opts: BackupServiceOptions): BackupService => {
  const { inventory, store, clock } = opts;
  const intervalMs = (opts.refreshSec ?? 300) * 1000;
  const maxAgeDays = opts.proofMaxAgeDays ?? 180;
  const deadlineMs = opts.sourceDeadlineMs ?? 30_000;
  const setTimer =
    opts.setTimer ??
    ((fn, ms) => {
      const handle = setTimeout(fn, ms);
      handle.unref();
      return handle;
    });
  const clearTimer = opts.clearTimer ?? ((h) => clearTimeout(h as NodeJS.Timeout));

  const runtimes: Runtime[] = opts.sources.map((source) => ({
    source,
    backups: [],
    reachable: false,
    lastReadAt: null,
    error: null,
    jobs: null,
  }));
  /** Proofs by subject key, as last read from the store. */
  let proofs = new Map<string, RestoreProof[]>();
  const listeners = new Set<BackupListener>();
  let running = false;
  let timer: unknown = null;
  let inflight: Promise<void> | null = null;

  const toBackup = (r: Runtime, b: Awaited<ReturnType<BackupSourcePort["listBackups"]>>[number]) =>
    ({ ...b, sourceName: r.source.name }) satisfies Backup;

  // ---- derived state --------------------------------------------------------------------

  const backupGone = (p: RestoreProof): boolean => {
    const r = runtimes.find((x) => x.source.name === p.backupSourceName);
    // Unknown or never-read source: nothing is known, so do not claim the backup is gone.
    if (!r || r.lastReadAt === null) return false;
    return !r.backups.some((b) => b.id === p.backupId && b.subject === p.subject);
  };

  const served = (p: RestoreProof): ServedProof => ({ ...p, backupGone: backupGone(p) });

  const compute = (): BackupState => {
    const now = clock();
    const inv = inventory.snapshot();
    const all = runtimes.flatMap((r) => r.backups);
    const subjects = buildSubjects({
      vms: inv.vms.map((v) => ({ vmid: v.ref.vmid, name: v.name })),
      inventoryKnown: inv.confirmedAt !== null,
      config: opts.subjectsConfig,
      backups: all,
    });
    const anyDown = runtimes.some((r) => !r.reachable);
    // Spec 109: schedules are known from the sources that reported jobs; with none, no flag.
    const scheduled = runtimes.flatMap((r) =>
      r.jobs === null ? [] : [{ name: r.source.name, report: r.jobs }],
    );
    const states = subjects.map((subject) => {
      const own = all.filter((b) => b.subject === subject.key);
      const contributing = new Set(own.map((b) => b.sourceName));
      const hasOk = own.some((b) => b.outcome === "ok");
      // Stale when a source that holds some of its backups is down, or when it has no backup
      // and any source is down (the missing backup may live in the source we cannot read).
      const stale =
        runtimes.some((r) => !r.reachable && contributing.has(r.source.name)) ||
        (!hasOk && anyDown);
      const jobs: SubjectJob[] = scheduled.flatMap(({ name, report }) =>
        report.jobs
          .filter((j) => j.subjects.includes(subject.key as SubjectKey))
          .map((j) => ({
            id: j.id,
            sourceName: name,
            enabled: j.enabled,
            schedule: j.schedule,
            storage: j.storage,
            retention: j.retention,
            selection: j.selection,
          })),
      );
      const unscheduled =
        scheduled.length > 0 &&
        (!jobs.some((j) => j.enabled) ||
          scheduled.some(({ report }) => report.uncovered.includes(subject.key as SubjectKey)));
      return computeSubjectState({
        subject,
        backups: own,
        jobs,
        unscheduled,
        proofs: (proofs.get(subject.key) ?? []).map(served),
        now,
        proofMaxAgeDays: maxAgeDays,
        stale,
      });
    });
    const readTimes = runtimes.flatMap((r) => (r.lastReadAt ? [r.lastReadAt.getTime()] : []));
    return {
      sources: runtimes.map((r) => ({
        name: r.source.name,
        kind: r.source.kind,
        reachable: r.reachable,
        lastReadAt: r.lastReadAt,
        error: r.error,
        schedules: r.jobs !== null,
      })),
      subjects: states.sort(compareSubjectStates),
      readAt: readTimes.length === 0 ? null : new Date(Math.max(...readTimes)),
    };
  };

  /** Read times move on every poll and are not a change worth an event. */
  const signature = (s: BackupState): string =>
    JSON.stringify({
      sources: s.sources.map((x) => ({ ...x, lastReadAt: null })),
      subjects: s.subjects,
    });
  let lastSignature = signature(compute());

  const emitIfChanged = (): void => {
    if (listeners.size === 0) {
      lastSignature = signature(compute());
      return;
    }
    const state = compute();
    const sig = signature(state);
    if (sig === lastSignature) return;
    lastSignature = sig;
    for (const l of [...listeners]) {
      try {
        l(state);
      } catch {
        // A broken listener must not stop the poll or the other listeners.
      }
    }
  };

  // ---- polling --------------------------------------------------------------------------

  const deadline = (): Date => new Date(clock().getTime() + deadlineMs);

  const loadProofs = async (): Promise<void> => {
    try {
      const next = new Map<string, RestoreProof[]>();
      let cursor: string | undefined;
      for (let page = 0; page < MAX_PROOF_PAGES; page++) {
        const res = await store.query<RestoreProof>(
          "restore-proof",
          {},
          { limit: PROOF_PAGE, ...(cursor !== undefined ? { cursor } : {}) },
        );
        for (const p of res.items) {
          const list = next.get(p.subject) ?? [];
          list.push(p);
          next.set(p.subject, list);
        }
        if (res.nextCursor === null) break;
        cursor = res.nextCursor;
      }
      proofs = next;
    } catch {
      // Keep the last good proofs; a store hiccup must not blank the page.
    }
  };

  /** Spec 109: a failed jobs read keeps the last jobs and leaves the backups alone. */
  const readJobs = async (r: Runtime, until: Date): Promise<void> => {
    if (r.source.capabilities().jobs !== true || r.source.listJobs === undefined) return;
    try {
      r.jobs = await r.source.listJobs(until);
    } catch {
      // The last known jobs stay; the source's own error comes from the backups read.
    }
  };

  const poll = async (): Promise<void> => {
    inventory.start();
    if (inventory.snapshot().confirmedAt === null) {
      try {
        await inventory.refreshNow();
      } catch {
        // The inventory reports its own failures through its snapshot.
      }
    }
    const until = deadline();
    await Promise.all(
      runtimes.map(async (r) => {
        try {
          const list = await r.source.listBackups(until);
          r.backups = list.map((b) => toBackup(r, b));
          r.reachable = true;
          r.lastReadAt = clock();
          r.error = null;
        } catch (e) {
          r.reachable = false;
          r.error = errText(e);
        }
        await readJobs(r, until);
      }),
    );
    await loadProofs();
    emitIfChanged();
  };

  const schedule = (): void => {
    if (timer !== null) clearTimer(timer);
    timer = null;
    if (!running) return;
    timer = setTimer(() => {
      timer = null;
      void refreshNow();
    }, intervalMs);
  };

  const refreshNow = (): Promise<void> => {
    inflight ??= poll().finally(() => {
      inflight = null;
      schedule();
    });
    return inflight;
  };

  // ---- reads and writes -----------------------------------------------------------------

  const requireKey = (key: string) => {
    const parsed = parseSubjectKey(key);
    if (parsed === null) {
      throw new GateError("bad-input", "key must be vm:<vmid> or service:<name>");
    }
    return parsed;
  };

  const sortedProofs = (list: readonly RestoreProof[]): ServedProof[] =>
    [...list]
      .sort(
        (a, b) =>
          asDate(b.performedAt).getTime() - asDate(a.performedAt).getTime() ||
          asDate(b.createdAt).getTime() - asDate(a.createdAt).getTime(),
      )
      .map(served);

  /** The checks and the append every proof shares: the backup must exist now and have succeeded. */
  const write = async (
    key: string,
    input: RecordProofInput,
    build: (
      valid: ReturnType<typeof validateProofInput>,
      subjectKey: SubjectKey,
      found: Awaited<ReturnType<BackupSourcePort["listBackups"]>>[number],
    ) => RestoreProof,
  ): Promise<RestoreProof> => {
    const subjectKey = requireKey(key);
    const valid = validateProofInput(input, clock());
    const runtime = runtimes.find((r) => r.source.name === valid.backupSourceName);
    if (!runtime) {
      throw new GateError("bad-input", `no such backup source: ${valid.backupSourceName}`);
    }
    let listed: Awaited<ReturnType<BackupSourcePort["listBackups"]>>;
    try {
      listed = await runtime.source.listBackups(deadline());
    } catch (e) {
      if (isPortError(e)) {
        throw new GateError(
          "unreachable",
          `backup source ${runtime.source.name} cannot be read; try again`,
        );
      }
      throw e;
    }
    // The read doubles as a refresh of this source's cache.
    runtime.backups = listed.map((b) => toBackup(runtime, b));
    runtime.reachable = true;
    runtime.lastReadAt = clock();
    runtime.error = null;
    const found = listed.find((b) => b.id === valid.backupId && b.subject === subjectKey);
    if (!found) {
      throw new GateError(
        "bad-input",
        `source ${runtime.source.name} holds no backup ${valid.backupId} for ${subjectKey}`,
      );
    }
    if (found.outcome !== "ok") {
      throw new GateError("bad-input", "only a completed, successful backup can be proven");
    }
    const record = build(valid, subjectKey, found);
    try {
      await store.append<RestoreProof>("restore-proof", () => record);
    } catch (e) {
      if (isPortError(e, "Unreachable")) {
        throw new GateError("unreachable", "record store unreachable; try again");
      }
      throw e;
    }
    proofs.set(subjectKey, [...(proofs.get(subjectKey) ?? []), record]);
    emitIfChanged();
    return record;
  };

  return {
    start() {
      if (running) return;
      running = true;
      void refreshNow();
    },
    stop() {
      running = false;
      if (timer !== null) clearTimer(timer);
      timer = null;
    },
    state: compute,
    runs() {
      const runs = runtimes
        .flatMap((r) => r.backups)
        .sort(
          (a, b) =>
            b.at.getTime() - a.at.getTime() ||
            (a.sourceName < b.sourceName ? 1 : a.sourceName > b.sourceName ? -1 : 0) ||
            (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
        );
      return { runs, unreachable: runtimes.filter((r) => !r.reachable).map((r) => r.source.name) };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    refreshNow,

    async subject(key) {
      const subjectKey = requireKey(key);
      // Proofs are read fresh: they are the part of the state an operator just wrote.
      let fresh: RestoreProof[];
      try {
        const res = await store.query<RestoreProof>(
          "restore-proof",
          { where: { subject: subjectKey } },
          { limit: 1000 },
        );
        fresh = res.items;
      } catch (e) {
        if (isPortError(e, "Unreachable")) {
          throw new GateError("unreachable", "record store unreachable; try again");
        }
        throw e;
      }
      proofs.set(subjectKey, fresh);
      const state = compute().subjects.find((s) => s.subject.key === subjectKey);
      if (!state) throw new GateError("not-found", `no such backup subject: ${subjectKey}`);
      return {
        subject: state.subject,
        state,
        recent: state.recent,
        proofs: sortedProofs(fresh),
      };
    },

    async recordProof(actor, key, input) {
      if (actor.kind !== "operator") {
        throw new GateError("not-operator", "only an operator can record a restore proof");
      }
      return write(key, input, (valid, subjectKey, found) =>
        buildRestoreProof({
          actor,
          subject: subjectKey,
          input: valid,
          backupAt: found.at,
          now: clock(),
        }),
      );
    },

    recordDrillProof(planId, key, input) {
      return write(key, input, (valid, subjectKey, found) =>
        buildDrillProof({
          planId,
          subject: subjectKey,
          input: valid,
          backupAt: found.at,
          now: clock(),
        }),
      );
    },
  };
};
