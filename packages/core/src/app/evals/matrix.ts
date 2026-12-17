// The model matrix (spec 176 D4): one golden set run once per chosen model for one role, with the
// other roles fixed, one run at a time. The runs are ordinary `eval-run` records that carry the
// comparison's id as `matrixId`; this service keeps the plan (the models, in order, and where each
// stands) as an `eval-matrix` record, drives the runs one after another, and can cancel.
//
// The role's configured model is never changed. Each run answers the role with the chosen model
// inside the runner (`withRoleOverride`), so nothing is written to the role setting and no other
// request sees the override. The service holds the eval service for the whole comparison, so a
// manual run cannot slip between two of its runs.
import {
  EVAL_MATRIX_SCHEMA_VERSION,
  type EvalMatrixRecord,
  type EvalMatrixView,
  type StartEvalMatrixRequest,
} from "@infra-plane/contracts";
import type { Actor } from "../../domain/audit.js";
import { newId } from "../../domain/ids.js";
import { GateError } from "../../domain/plan.js";
import { isPortError } from "../../ports/errors.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import { type EvalService, evalRunSummaryView } from "./service.js";

/** What the comparison needs to know of the model service. */
export interface MatrixModels {
  configuredModels(): Promise<{
    readonly roles: ReadonlyArray<{
      readonly role: string;
      readonly provider: string;
      readonly model: string;
    }>;
    readonly providers: readonly string[];
  }>;
}

export interface EvalMatrixService {
  /** Starts a comparison and returns its record (state `running`) without waiting. Operator only. */
  start(actor: Actor, req: StartEvalMatrixRequest): Promise<EvalMatrixRecord>;
  /** Newest first. */
  list(): Promise<EvalMatrixRecord[]>;
  /** Throws GateError not-found. */
  get(id: string): Promise<EvalMatrixRecord>;
  /** Stops the comparison: the run going is cancelled and the rest are not started. Operator only. */
  cancel(actor: Actor, id: string): Promise<EvalMatrixRecord>;
  /** The comparison with each entry's run, side by side. */
  view(record: EvalMatrixRecord): Promise<EvalMatrixView>;
  /** Resolves when no comparison is going; for shutdown and tests. */
  idle(): Promise<void>;
}

export interface EvalMatrixServiceOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  readonly evals: EvalService;
  readonly models: MatrixModels;
}

interface Driver {
  cancelled: boolean;
  readonly done: Promise<void>;
}

export const createEvalMatrixService = (opts: EvalMatrixServiceOptions): EvalMatrixService => {
  const { store, clock, evals, models } = opts;
  const drivers = new Map<string, Driver>();

  const requireOperator = (actor: Actor, what: string): void => {
    if (actor.kind !== "operator") {
      throw new GateError("not-operator", `only an operator can ${what}`);
    }
  };

  const load = async (id: string): Promise<EvalMatrixRecord> => {
    const r = await store.get<EvalMatrixRecord>("eval-matrix", id);
    if (!r) throw new GateError("not-found", `no such model comparison: ${id}`);
    return r;
  };

  const write = async (prev: EvalMatrixRecord, patch: Partial<EvalMatrixRecord>) => {
    const next: EvalMatrixRecord = { ...prev, ...patch, version: prev.version + 1 };
    try {
      await store.compareAndSet("eval-matrix", prev.id, prev.version, next);
    } catch (err) {
      if (isPortError(err, "VersionConflict")) {
        throw new GateError("stale-version", "the comparison changed; reload and try again");
      }
      throw err;
    }
    return next;
  };

  /** A comparison no live driver owns was cut off by a restart: close it as failed. */
  const reconcile = async (r: EvalMatrixRecord): Promise<EvalMatrixRecord> => {
    if (r.state !== "running" || drivers.has(r.id)) return r;
    try {
      return await write(r, { state: "failed", finishedAt: clock().toISOString() });
    } catch {
      return load(r.id);
    }
  };

  const drive = async (actor: Actor, first: EvalMatrixRecord, driver: Driver): Promise<void> => {
    let current = first;
    let failed = false;
    try {
      for (const [i, entry] of first.entries.entries()) {
        if (driver.cancelled) break;
        const run = await evals.start(actor, first.set, {
          override: { role: first.role, provider: entry.provider, model: entry.model },
          matrixId: first.id,
        });
        current = await write(current, {
          entries: current.entries.map((e, j) => (j === i ? { ...e, runId: run.id } : e)),
        });
        await evals.wait(run.id);
        const ended = await evals.get(run.id);
        if (ended.state === "failed") failed = true;
        if (ended.state === "cancelled") driver.cancelled = true;
      }
      await write(current, {
        state: driver.cancelled ? "cancelled" : failed ? "failed" : "finished",
        finishedAt: clock().toISOString(),
      });
    } catch {
      await write(current, { state: "failed", finishedAt: clock().toISOString() }).catch(
        () => undefined,
      );
    } finally {
      evals.unlock(first.id);
    }
  };

  return {
    async start(actor, req) {
      requireOperator(actor, "start a model comparison");
      if (!evals.sets().some((s) => s.name === req.set)) {
        throw new GateError("not-found", `no such eval set: ${req.set}`);
      }
      const known = await models.configuredModels();
      for (const m of req.models) {
        if (!known.providers.includes(m.provider)) {
          throw new GateError(
            "evals.matrix_invalid",
            `There is no provider named "${m.provider}" in the model settings.`,
          );
        }
      }
      const id = newId("eval-matrix");
      // Holds the eval service first: a refusal here leaves nothing behind.
      evals.lock(actor, id);
      const configured = known.roles.find((r) => r.role === req.role);
      const now = clock();
      const record: EvalMatrixRecord = {
        id,
        version: 1,
        createdAt: now,
        schema: EVAL_MATRIX_SCHEMA_VERSION,
        actor,
        set: req.set,
        role: req.role,
        configured: configured ? { provider: configured.provider, model: configured.model } : null,
        entries: req.models.map((m) => ({ provider: m.provider, model: m.model, runId: null })),
        state: "running",
        startedAt: now.toISOString(),
        finishedAt: null,
      };
      let release: () => void = () => undefined;
      const done = new Promise<void>((resolve) => {
        release = resolve;
      });
      const driver: Driver = { cancelled: false, done };
      drivers.set(id, driver);
      try {
        await store.put("eval-matrix", record);
      } catch (err) {
        drivers.delete(id);
        evals.unlock(id);
        release();
        throw err;
      }
      void drive(actor, record, driver).finally(() => {
        drivers.delete(id);
        release();
      });
      return record;
    },

    async list() {
      const out: EvalMatrixRecord[] = [];
      let cursor: string | undefined;
      for (let i = 0; i < 20; i++) {
        const page = await store.query<EvalMatrixRecord>(
          "eval-matrix",
          {},
          { limit: 100, ...(cursor ? { cursor } : {}) },
        );
        out.push(...page.items);
        if (!page.nextCursor) break;
        cursor = page.nextCursor;
      }
      const sorted = out.sort(
        (a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1),
      );
      return Promise.all(sorted.map(reconcile));
    },

    async get(id) {
      return reconcile(await load(id));
    },

    async cancel(actor, id) {
      requireOperator(actor, "cancel a model comparison");
      const r = await reconcile(await load(id));
      const driver = drivers.get(id);
      if (r.state !== "running" || !driver) {
        throw new GateError("precheck-failed", "the comparison has already ended");
      }
      driver.cancelled = true;
      const going = [...r.entries].reverse().find((e) => e.runId !== null)?.runId;
      if (going) await evals.cancel(actor, going).catch(() => undefined);
      await driver.done;
      return load(id);
    },

    async view(r) {
      const entries = await Promise.all(
        r.entries.map(async (e) => {
          const run = e.runId ? await evals.get(e.runId).catch(() => null) : null;
          return {
            provider: e.provider,
            model: e.model,
            run: run ? evalRunSummaryView(run) : null,
          };
        }),
      );
      return {
        matrixId: r.id,
        set: r.set,
        role: r.role,
        configured: r.configured,
        state: r.state,
        startedAt: r.startedAt,
        finishedAt: r.finishedAt,
        entries,
      };
    },

    async idle() {
      await Promise.all([...drivers.values()].map((d) => d.done));
    },
  };
};
