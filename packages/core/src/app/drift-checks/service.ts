// The drift-check service (spec 073): one run gathers three kinds of evidence and stores one
// `drift-check` record.
//   - stack drift: the spec 056 three-way join for every stack, reused unchanged (FR-002);
//   - config drift: for each stack whose deploy runner offers `check-diff`, the runner's check-mode
//     diff at the stack's last successfully deployed revision (FR-003, R3). A runner without check
//     mode, a stack no runner serves and a stack never deployed are "not checked", with the reason;
//     none of them is drift. The diff is redacted and capped at 64 KiB before it is stored;
//   - IaC drift: a refresh-only plan in every workspace of every IaC runner. The port has no apply.
// A stack with a deploy in progress is skipped as `deploying` for the run (R5). One source failing
// never stops the run; the run fails only when every source failed, and the findings of earlier
// runs stay with their time. Reconcile is a hook the caller supplies (reconcile.ts): it sees the
// stacks that drifted and can only propose a plan through the gate.
import {
  type ConfigDrift,
  DRIFT_CHECK_DIFF_MAX_BYTES,
  type DriftCheckStack,
  type DriftCheckSummary,
  type DriftCheckView,
  type DriftReport,
  type IacWorkspaceFinding,
  type LastDriftCheck,
  type ReconcileOutcome,
  type StackDrift,
} from "@infra-plane/contracts";
import { redactSecretAssignments } from "../../domain/deploy-redact.js";
import { redactSecrets } from "../../domain/redact.js";
import type { DeployPreview } from "../../ports/deploy-runner.js";
import type { IacRunnerPort } from "../../ports/iac-runner.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import type { DeployRunners } from "../deploy-runners.js";
import { stackKeyOf } from "../deploys.js";
import type { DriftService } from "../drift.js";
import { isDrifted } from "../drift-join.js";
import type { DeployJournal } from "../gate-stack.js";
import { createDriftCheckStore, type DriftCheckStore } from "./records.js";

/** What the reconcile hook is told about each stack of the run. */
export interface ReconcileCandidate {
  readonly host: string;
  readonly stack: string;
  /** `<host>/<stack>`. */
  readonly key: string;
  /** Stack or config drift was found (and the stack was not skipped). */
  readonly drifted: boolean;
}

export type ReconcileHook = (
  candidates: readonly ReconcileCandidate[],
) => Promise<readonly ReconcileOutcome[]>;

export interface DriftCheckServiceOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  /** The spec 056 drift service; absent when no desired-state source is configured. */
  readonly drift?: Pick<DriftService, "report">;
  /** The configured deploy runners; absent: no stack is config-checked. */
  readonly runners?: Pick<DeployRunners, "runnerFor">;
  /** The deploy records, for the last deployed revision and a deploy in progress. */
  readonly journal?: Pick<DeployJournal, "history">;
  /** The IaC runners; each serves its own workspaces. */
  readonly iac?: readonly IacRunnerPort[];
  /** Proposes plans for opted-in stacks (spec 073 T006). */
  readonly reconcile?: ReconcileHook;
  /** The longest a stack's check-diff or a workspace's plan may take, whatever the run's deadline. Default 120 s. */
  readonly stepTimeoutMs?: number;
}

export interface RunDriftCheckInput {
  readonly scheduleRunId?: string | null;
  /** The run's own deadline. Default five minutes from the start. */
  readonly deadline?: Date;
}

export interface DriftCheckService {
  /** Runs one check and stores it. Never throws for a source that fails. */
  run(input?: RunDriftCheckInput): Promise<DriftCheckView>;
  /** The latest checks, newest first. */
  list(limit?: number): Promise<DriftCheckView[]>;
  get(id: string): Promise<DriftCheckView | null>;
  /** The latest check of any outcome; null before the first. */
  latest(): Promise<DriftCheckView | null>;
  /** The latest check that succeeded: the findings the Inbox and the report stand on. */
  latestSucceeded(): Promise<DriftCheckView | null>;
  /** Whether any source the check reads is configured. */
  configured(): boolean;
}

const DEFAULT_RUN_MS = 300_000;
const DEFAULT_STEP_MS = 120_000;
const REASON_MAX = 300;
const TRUNCATION_NOTE = "\n[diff cut at 64 KiB]";

const reasonOf = (e: unknown): string =>
  redactSecrets(e instanceof Error ? e.message : String(e)).slice(0, REASON_MAX);

/** The per-stack counts the summary and the Inbox share. */
export const configDrifted = (c: DriftCheckStack): boolean => c.config.state === "drifted";
export const stackDrifted = (c: DriftCheckStack): boolean => isDrifted(c.stack);

export const summaryOf = (c: DriftCheckView): DriftCheckSummary => ({
  id: c.id,
  startedAt: c.startedAt,
  finishedAt: c.finishedAt,
  outcome: c.outcome,
  stacksChecked: c.stacks.filter((s) => s.skipped === null).length,
  stacksDrifted: c.stacks.filter(stackDrifted).length,
  configDrifted: c.stacks.filter(configDrifted).length,
  workspacesDrifted: c.workspaces.filter((w) => w.state === "drifted").length,
  workspacesFailed: c.workspaces.filter((w) => w.state === "failed").length,
  plansProposed: c.reconcile.filter((r) => r.planId !== null && r.reason.startsWith("proposed"))
    .length,
});

export const lastCheckOf = (c: DriftCheckView): LastDriftCheck => ({
  id: c.id,
  finishedAt: c.finishedAt,
  outcome: c.outcome,
});

/** Redacts, then cuts to the 64 KiB cap on a character boundary. */
export const cappedDiff = (text: string): string => {
  const clean = redactSecrets(redactSecretAssignments(text));
  const bytes = Buffer.from(clean, "utf8");
  if (bytes.length <= DRIFT_CHECK_DIFF_MAX_BYTES) return clean;
  return `${bytes.subarray(0, DRIFT_CHECK_DIFF_MAX_BYTES).toString("utf8").replace(/�$/, "")}${TRUNCATION_NOTE}`;
};

/**
 * The drift report with the latest check's pointer and workspaces (spec 073 FR-010). The pointer
 * is the latest run of any outcome, so a failed run shows; the workspaces are those of the latest
 * run that succeeded. A service that cannot be read leaves the report as it was.
 */
export const withDriftChecks = async (
  report: DriftReport,
  checks: Pick<DriftCheckService, "latest" | "latestSucceeded"> | undefined,
): Promise<DriftReport> => {
  if (!checks) return report;
  try {
    const [latest, good] = await Promise.all([checks.latest(), checks.latestSucceeded()]);
    return {
      ...report,
      lastCheck: latest ? lastCheckOf(latest) : null,
      workspaces: good ? good.workspaces : [],
    };
  } catch {
    return report;
  }
};

export const createDriftCheckService = (opts: DriftCheckServiceOptions): DriftCheckService => {
  const checks: DriftCheckStore = createDriftCheckStore(opts.store);
  const stepMs = opts.stepTimeoutMs ?? DEFAULT_STEP_MS;

  const stepDeadline = (runDeadline: Date): Date => {
    const own = opts.clock().getTime() + stepMs;
    return new Date(Math.min(own, runDeadline.getTime()));
  };

  const notChecked = (reason: string, revision: string | null = null): ConfigDrift => ({
    state: "not-checked",
    reason,
    diff: null,
    revision,
  });

  /** The config result of one stack, plus whether a deploy of it is in progress. */
  const configOf = async (
    s: StackDrift,
    runDeadline: Date,
  ): Promise<{ config: ConfigDrift; deploying: boolean }> => {
    const runner = opts.runners?.runnerFor(s.host, s.stack) ?? null;
    let history: Awaited<ReturnType<NonNullable<typeof opts.journal>["history"]>> = [];
    if (opts.journal) {
      try {
        history = await opts.journal.history(s.host, s.stack);
      } catch (e) {
        return {
          config: { ...notChecked(`deploy records unreadable: ${reasonOf(e)}`) },
          deploying: false,
        };
      }
    }
    if (history.some((r) => r.outcome === "running")) {
      return { config: notChecked("a deploy is in progress"), deploying: true };
    }
    if (!runner)
      return { config: notChecked("no deploy runner serves this stack"), deploying: false };
    if (!runner.describe().previews.includes("check-diff")) {
      return { config: notChecked("the deploy runner has no check mode"), deploying: false };
    }
    const deployed = history.find((r) => r.outcome === "succeeded")?.revision ?? null;
    if (deployed === null) {
      return { config: notChecked("the stack was never deployed from here"), deploying: false };
    }
    let preview: DeployPreview;
    try {
      preview = await runner.preview(
        {
          host: s.host,
          stack: s.stack,
          revision: deployed,
          previousRevision: deployed,
          kind: "deploy",
        },
        "check-diff",
        stepDeadline(runDeadline),
      );
    } catch (e) {
      return {
        config: { state: "failed", reason: reasonOf(e), diff: null, revision: deployed },
        deploying: false,
      };
    }
    if (!preview.ok) {
      return {
        config: {
          state: "failed",
          reason: redactSecrets(preview.error ?? "the check failed").slice(0, REASON_MAX),
          diff: null,
          revision: deployed,
        },
        deploying: false,
      };
    }
    if (preview.text.trim() === "") {
      return {
        config: { state: "in-sync", reason: null, diff: null, revision: deployed },
        deploying: false,
      };
    }
    return {
      config: {
        state: "drifted",
        reason: null,
        diff: cappedDiff(preview.text),
        revision: deployed,
      },
      deploying: false,
    };
  };

  const workspacesOf = async (runDeadline: Date): Promise<IacWorkspaceFinding[]> => {
    const out: IacWorkspaceFinding[] = [];
    for (const runner of opts.iac ?? []) {
      for (const w of runner.describe().workspaces) {
        try {
          out.push(await runner.checkDrift(w.id, stepDeadline(runDeadline)));
        } catch (e) {
          // A runner that cannot be reached, or an unknown workspace, is a failed workspace. Only
          // the word is kept; the thrown text may name a path.
          void e;
          out.push({
            id: w.id,
            state: "failed",
            errorWord: "unreachable",
            resources: [],
            detailsUnavailable: false,
          });
        }
      }
    }
    return out;
  };

  return {
    configured: () => opts.drift !== undefined || (opts.iac ?? []).length > 0,

    async run(input = {}) {
      const startedAt = opts.clock();
      const runDeadline = input.deadline ?? new Date(startedAt.getTime() + DEFAULT_RUN_MS);

      let report: DriftReport | null = null;
      let reportError: string | null = null;
      if (opts.drift) {
        try {
          report = await opts.drift.report();
        } catch (e) {
          reportError = reasonOf(e);
        }
      }
      const sourcesDown =
        opts.drift !== undefined &&
        (report === null || (report.sources.length > 0 && report.sources.every((x) => !x.ok)));

      const stacks: DriftCheckStack[] = [];
      for (const s of report?.stacks ?? []) {
        const { config, deploying } = await configOf(s, runDeadline);
        stacks.push({
          key: stackKeyOf(s.host, s.stack),
          stack: s,
          config,
          skipped: deploying ? "deploying" : null,
        });
      }
      const workspaces = await workspacesOf(runDeadline);

      // The run fails only when every source it read failed.
      const iacDown = workspaces.length > 0 && workspaces.every((w) => w.state === "failed");
      const hasStackSource = opts.drift !== undefined;
      const hasIac = workspaces.length > 0;
      const failed =
        (hasStackSource || hasIac) && (!hasStackSource || sourcesDown) && (!hasIac || iacDown);

      let reconcile: readonly ReconcileOutcome[] = [];
      if (!failed && opts.reconcile) {
        try {
          reconcile = await opts.reconcile(
            stacks.map((c) => ({
              host: c.stack.host,
              stack: c.stack.stack,
              key: c.key,
              drifted: c.skipped === null && (stackDrifted(c) || configDrifted(c)),
            })),
          );
        } catch (e) {
          reconcile = [{ stack: "*", planId: null, reason: `reconcile failed: ${reasonOf(e)}` }];
        }
      }

      const finishedAt = opts.clock();
      return checks.append({
        startedAt: startedAt.toISOString(),
        finishedAt: finishedAt.toISOString(),
        outcome: failed ? "failed" : "succeeded",
        scheduleRunId: input.scheduleRunId ?? null,
        error: failed
          ? (reportError ??
            (hasStackSource && hasIac
              ? "every desired-state source and every IaC workspace failed"
              : hasIac
                ? "every IaC workspace failed"
                : "every desired-state source failed"))
          : null,
        stacks: failed ? [] : stacks,
        workspaces,
        reconcile: [...reconcile],
      });
    },

    list: (limit) => checks.recent(limit),
    get: (id) => checks.get(id),
    async latest() {
      return (await checks.recent(1))[0] ?? null;
    },
    async latestSucceeded() {
      return (await checks.recent()).find((c) => c.outcome === "succeeded") ?? null;
    },
  };
};
