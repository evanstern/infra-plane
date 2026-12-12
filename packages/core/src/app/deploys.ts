// Deploy records (spec 058, FR-005, FR-008): one stored record per applied deploy, written as the
// stack family runs (running, then succeeded or failed) and read back newest first for a stack's
// history, the Timeline and the Inbox. The record holds redacted text only; it never holds a
// secret value. The gate's stack family writes through the `DeployJournal` side; the surfaces read
// through `list` and `failures`.
import {
  DEPLOY_LAST_EVENTS,
  type DeployOutcome,
  type DeployRunnerInfo,
  type DeployRecordView,
  type RunnerEventView,
} from "@infra-plane/contracts";
import { newId } from "../domain/ids.js";
import { redactSecrets } from "../domain/redact.js";
import { isPortError } from "../ports/errors.js";
import type { DesiredStatePort } from "../ports/desired-state.js";
import type { RecordStorePort, StoredRecord } from "../ports/record-store.js";
import type { DeployRunners } from "./deploy-runners.js";
import type { DeployJournal } from "./gate-stack.js";

/** The stored shape: the view, plus the store's own fields and the `host/stack` key to filter on. */
export interface DeployRecord extends StoredRecord, Omit<DeployRecordView, "id"> {
  readonly stackKey: string;
}

/** What a stack page needs to offer Deploy and Roll back (GET /api/deploys). */
export interface StackDeployInfo {
  /** The runner that serves the stack; null when none does. */
  readonly runner: DeployRunnerInfo | null;
  /** The revision the declared source holds now; null when no source holds files for the stack. */
  readonly declaredRevision: string | null;
  /** Whether that source can serve an older revision; null when unknown. */
  readonly history: boolean | null;
}

export interface DeployService extends DeployJournal {
  /** The runner and declared revision for a stack. Never throws for a source that cannot answer. */
  info(host: string, stack: string): Promise<StackDeployInfo>;
  /** The stack's deploys, newest first (at most `limit`, default 50). */
  list(host: string, stack: string, limit?: number): Promise<DeployRecordView[]>;
  /** Every stack whose latest deploy failed: that latest record, newest first. */
  failures(): Promise<DeployRecordView[]>;
  /** Every finished or running deploy, newest first; for the Timeline. */
  all(): Promise<DeployRecordView[]>;
}

const PAGE = 100;
const MAX_PAGES = 50;
const TEXT_MAX = 2000;

export const stackKeyOf = (host: string, stack: string): string => `${host}/${stack}`;

const viewOf = (r: DeployRecord): DeployRecordView => ({
  id: r.id,
  host: r.host,
  stack: r.stack,
  revision: r.revision,
  previousRevision: r.previousRevision,
  runnerId: r.runnerId,
  kind: r.kind,
  outcome: r.outcome,
  planId: r.planId,
  actor: r.actor,
  startedAt: r.startedAt,
  finishedAt: r.finishedAt,
  eventCount: r.eventCount,
  lastEvents: r.lastEvents,
});

/** Events as stored: redacted again and bounded, whatever a runner sent. */
const keep = (events: readonly RunnerEventView[]): RunnerEventView[] =>
  events.slice(-DEPLOY_LAST_EVENTS).map((e) => ({
    seq: e.seq,
    at: e.at,
    kind: e.kind,
    text: redactSecrets(e.text).slice(0, TEXT_MAX),
  }));

export const createDeployService = (opts: {
  readonly store: RecordStorePort;
  readonly clock?: () => Date;
  /** The configured runners; without them `info` reports no runner. */
  readonly runners?: Pick<DeployRunners, "runnerFor">;
  /** The desired-state sources `info` reads the declared revision from. */
  readonly desired?: readonly DesiredStatePort[];
}): DeployService => {
  const { store } = opts;
  const clock = opts.clock ?? (() => new Date());

  const update = async (
    id: string,
    change: (r: DeployRecord) => Partial<DeployRecord> | null,
  ): Promise<void> => {
    for (let attempt = 0; attempt < 5; attempt++) {
      const cur = await store.get<DeployRecord>("deploy", id);
      if (!cur) return;
      const patch = change(cur);
      if (patch === null) return;
      try {
        await store.compareAndSet("deploy", id, cur.version, {
          ...cur,
          ...patch,
          version: cur.version + 1,
        });
        return;
      } catch (e) {
        if (isPortError(e, "VersionConflict")) continue;
        throw e;
      }
    }
  };

  const query = async (
    where: Record<string, string>,
    limit: number,
  ): Promise<DeployRecordView[]> => {
    const out: DeployRecordView[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES && out.length < limit; page++) {
      const res = await store.query<DeployRecord>(
        "deploy",
        { where },
        { limit: PAGE, ...(cursor !== undefined ? { cursor } : {}) },
      );
      out.push(...res.items.map(viewOf));
      if (res.nextCursor === null) break;
      cursor = res.nextCursor;
    }
    // Newest first by start time, whatever order the store returned.
    return out.sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt)).slice(0, limit);
  };

  const service: DeployService = {
    async info(host, stack) {
      const runner = opts.runners?.runnerFor(host, stack) ?? null;
      const described = runner?.describe();
      let declaredRevision: string | null = null;
      let history: boolean | null = null;
      for (const source of opts.desired ?? []) {
        if (source.describe().role !== "declared") continue;
        try {
          const r = await source.revision({ host, stack });
          declaredRevision = r.revision;
          history = r.history;
          break;
        } catch {
          // A source that does not hold the stack, or cannot be read, leaves the answer unknown.
        }
      }
      return {
        runner: described
          ? { id: described.id, kind: described.kind, previews: [...described.previews] }
          : null,
        declaredRevision,
        history,
      };
    },
    history: (host, stack) => query({ stackKey: stackKeyOf(host, stack) }, 500),
    list: (host, stack, limit = 50) => query({ stackKey: stackKeyOf(host, stack) }, limit),
    all: () => query({}, PAGE * MAX_PAGES),

    async failures() {
      const byStack = new Map<string, DeployRecordView>();
      // Newest first: the first record seen for a stack is its latest.
      for (const r of await service.all()) {
        const key = stackKeyOf(r.host, r.stack);
        if (!byStack.has(key) && r.outcome !== "running") byStack.set(key, r);
      }
      return [...byStack.values()].filter((r) => r.outcome === "failed");
    },

    async begin(input) {
      const id = newId("deploy");
      const rec: DeployRecord = {
        id,
        version: 1,
        createdAt: new Date(input.startedAt),
        stackKey: stackKeyOf(input.host, input.stack),
        host: input.host,
        stack: input.stack,
        revision: input.revision,
        previousRevision: input.previousRevision,
        runnerId: input.runnerId,
        kind: input.kind,
        outcome: "running" satisfies DeployOutcome,
        planId: input.planId,
        actor: redactSecrets(input.actor).slice(0, 200),
        startedAt: input.startedAt,
        finishedAt: null,
        eventCount: 0,
        lastEvents: [],
      };
      await store.put("deploy", rec);
      void clock;
      return viewOf(rec);
    },

    async progress(id, change) {
      await update(id, (r) =>
        r.outcome === "running"
          ? { eventCount: change.eventCount, lastEvents: keep(change.lastEvents) }
          : null,
      );
    },

    async finish(id, change) {
      await update(id, () => ({
        outcome: change.outcome,
        finishedAt: change.finishedAt,
        eventCount: change.eventCount,
        lastEvents: keep(change.lastEvents),
      }));
    },

    async abandon(planId, finishedAt, message) {
      for (const r of await query({ planId }, 10)) {
        if (r.outcome !== "running") continue;
        await update(r.id, (cur) => ({
          outcome: "failed",
          finishedAt,
          lastEvents: keep([
            ...cur.lastEvents,
            { seq: cur.eventCount, at: finishedAt, kind: "failed", text: message },
          ]),
          eventCount: cur.eventCount + 1,
        }));
      }
    },
  };
  return service;
};
