// The stack action family (spec 058, ADR-0009): `stack.deploy` deploys one stack at a revision
// through the deploy-runner port, `stack.rollback` deploys a revision that was deployed before.
// Plan time chooses the runner, reads the declared revision, makes every preview the runner
// offers (compose-diff in the core from the desired-state source, check-diff and dry-run from the
// runner) and stores them on the plan. The fingerprint is the declared revision plus the images the
// stack's workloads run (R5); apply refuses on drift. Apply runs one step: the runner's events
// stream into the plan's task log as they happen and into a deploy record (R4), all redacted.
import {
  DEPLOY_LAST_EVENTS,
  DEPLOY_PREVIEW_MAX_BYTES,
  type DeployPreview,
  type DeployPreviewKind,
  type DeployRecordView,
  type RunnerEventView,
} from "@infra-plane/contracts";
import { redactSecretAssignments } from "../domain/deploy-redact.js";
import {
  type PlanFingerprint,
  type StackFingerprint,
  stackDriftFields,
} from "../domain/fingerprint.js";
import {
  GateError,
  isStackTarget,
  newStep,
  type PlanRecord,
  type PlanStep,
  type StackPlanTarget,
} from "../domain/plan.js";
import { redactSecrets } from "../domain/redact.js";
import {
  type StoredTaskLogLine,
  TASK_LOG_MAX_LINES,
  type TaskLogRecord,
  taskLogId,
} from "../domain/task-log.js";
import { unifiedDiff } from "../domain/text-diff.js";
import type { DeployRequest, DeployResult, DeployRunnerPort } from "../ports/deploy-runner.js";
import type { DesiredStatePort, StackFile, StackRef } from "../ports/desired-state.js";
import { isPortError } from "../ports/errors.js";
import type { WorkloadRuntimePort } from "../ports/workload-runtime.js";
import type { DeployRunners } from "./deploy-runners.js";
import type {
  ActionFamily,
  GateKit,
  PlanInput,
  PlannedChange,
  TargetCounterRef,
} from "./gate-family.js";
import type { SandboxChecks } from "./sandbox/checks.js";

/** What the family needs to write a deploy record as it runs; `createDeployService` implements it. */
export interface DeployJournal {
  /** The stack's deploy records, newest first. */
  history(host: string, stack: string): Promise<readonly DeployRecordView[]>;
  /** Writes a record in the `running` state. */
  begin(input: {
    readonly host: string;
    readonly stack: string;
    readonly revision: string;
    readonly previousRevision: string | null;
    readonly runnerId: string;
    readonly kind: "deploy" | "rollback";
    readonly planId: string;
    readonly actor: string;
    readonly startedAt: string;
  }): Promise<DeployRecordView>;
  /** Updates a running record's event count and last events. */
  progress(
    id: string,
    change: { readonly eventCount: number; readonly lastEvents: readonly RunnerEventView[] },
  ): Promise<void>;
  /** Ends a record. */
  finish(
    id: string,
    change: {
      readonly outcome: "succeeded" | "failed";
      readonly finishedAt: string;
      readonly eventCount: number;
      readonly lastEvents: readonly RunnerEventView[];
      readonly message: string;
    },
  ): Promise<void>;
  /** Start-up recovery: a record of this plan still running becomes failed. */
  abandon(planId: string, finishedAt: string, message: string): Promise<void>;
}

export interface StackGateOptions {
  readonly runners: Pick<DeployRunners, "runnerFor">;
  /** The desired-state sources; the first `declared` one that holds files for a stack serves it. */
  readonly desired: readonly DesiredStatePort[];
  readonly journal: DeployJournal;
  /** How long previews may take in all. Default 60 s. */
  readonly previewTimeoutMs?: number;
  /**
   * The sandbox check (spec 181 D8): absent when IP_SANDBOX is unset, and then no preview is added.
   * Each recipe that applies to a stack runs on the declared files as one `sandbox-check` preview.
   */
  readonly sandbox?: SandboxChecks;
}

type Runtimes = ReadonlyMap<
  string,
  { readonly port: WorkloadRuntimePort; readonly vmid: number | null }
>;

const PREVIEW_ORDER: readonly DeployPreviewKind[] = ["compose-diff", "check-diff", "dry-run"];
const FLUSH_MS = 150;
const LINE_MAX = 2000;
const MESSAGE_MAX = 500;
const ERROR_MAX = 1000;

const counterRef = (host: string, stack: string): TargetCounterRef => ({
  id: `urn:infra-plane:target-counter:stack:${encodeURIComponent(host)}:${encodeURIComponent(stack)}`,
  target: { kind: "stack", host, stack },
});

const short = (rev: string): string => (rev.length > 12 ? rev.slice(0, 12) : rev);

/** Cuts text to the preview cap and says so. */
const capped = (text: string): { text: string; truncated: boolean } =>
  text.length > DEPLOY_PREVIEW_MAX_BYTES
    ? { text: text.slice(0, DEPLOY_PREVIEW_MAX_BYTES), truncated: true }
    : { text, truncated: false };

const failedPreview = (kind: DeployPreviewKind, error: string): DeployPreview => ({
  kind,
  ok: false,
  text: "",
  error: redactSecrets(error).slice(0, ERROR_MAX),
  truncated: false,
});

export const createStackFamily = (
  kit: GateKit,
  opts: StackGateOptions,
  runtimes: Runtimes,
): ActionFamily => {
  const sources = opts.desired.filter((d) => d.describe().role === "declared");

  const targetOf = (plan: PlanRecord): StackPlanTarget => {
    if (!isStackTarget(plan.target)) throw new Error(`plan ${plan.id} is not a stack plan`);
    return plan.target;
  };

  /** The first declared source that holds files for the stack; null when none does. */
  const readRevision = async (
    ref: StackRef,
  ): Promise<{ source: DesiredStatePort; revision: string; history: boolean } | null> => {
    for (const source of sources) {
      try {
        const r = await source.revision(ref);
        return { source, revision: r.revision, history: r.history };
      } catch (e) {
        if (isPortError(e, "Unreachable")) {
          throw new GateError("unreachable", "the desired-state source is unreachable; try again");
        }
        if (isPortError(e, "NotFound") || isPortError(e, "Unsupported")) continue;
        throw e;
      }
    }
    return null;
  };

  const imagesOf = async (host: string, stack: string): Promise<string[]> => {
    const entry = runtimes.get(host);
    if (!entry) return [];
    try {
      const ws = await entry.port.listWorkloads();
      const refs = ws
        .filter((w) => w.stack === stack && w.image !== null)
        .map((w) => w.image?.ref ?? "");
      return [...new Set(refs)].sort();
    } catch (e) {
      if (isPortError(e, "Unreachable")) {
        throw new GateError("runtime.unreachable", "runtime host unreachable; try again");
      }
      throw e;
    }
  };

  const filesAt = async (
    source: DesiredStatePort,
    ref: StackRef,
    revision: string,
  ): Promise<readonly StackFile[]> => source.files(ref, revision);

  const composeDiff = async (
    source: DesiredStatePort,
    ref: StackRef,
    previous: string | null,
    target: string,
  ): Promise<DeployPreview> => {
    try {
      const after = await filesAt(source, ref, target);
      let before: readonly StackFile[] = [];
      if (previous !== null) {
        try {
          before = await filesAt(source, ref, previous);
        } catch (e) {
          return failedPreview(
            "compose-diff",
            `the previous revision ${short(previous)} cannot be read from the source: ${kit.errText(e)}`,
          );
        }
      }
      const body = unifiedDiff(before, after);
      const note =
        previous === null
          ? "No earlier deploy is recorded, so every declared line is shown as added.\n"
          : "";
      const text =
        body === ""
          ? `No declared file changed between ${short(previous ?? "")} and ${short(target)}.`
          : `${note}${body}`;
      const cut = capped(redactSecrets(redactSecretAssignments(text)));
      return {
        kind: "compose-diff",
        ok: true,
        text: cut.text,
        error: null,
        truncated: cut.truncated,
      };
    } catch (e) {
      return failedPreview("compose-diff", `the declared files cannot be read: ${kit.errText(e)}`);
    }
  };

  const runnerPreview = async (
    runner: DeployRunnerPort,
    req: DeployRequest,
    kind: DeployPreviewKind,
    deadline: Date,
  ): Promise<DeployPreview> => {
    try {
      const p = await runner.preview(req, kind, deadline);
      // A check-mode diff can hold a declared file line, so secret-named assignments lose their value too.
      const cut = capped(redactSecrets(redactSecretAssignments(p.text)));
      return {
        kind,
        ok: p.ok,
        text: p.ok ? cut.text : "",
        error: p.error === null ? null : redactSecrets(p.error).slice(0, ERROR_MAX),
        truncated: cut.truncated || p.truncated,
      };
    } catch (e) {
      return failedPreview(kind, `the preview did not run: ${kit.errText(e)}`);
    }
  };

  const planFor = async (input: PlanInput, rollback: boolean): Promise<PlannedChange> => {
    const host = input.host;
    const stack = input.stack;
    if (typeof host !== "string" || host === "") {
      throw new GateError("bad-input", "host must be the name of a runtime host");
    }
    if (typeof stack !== "string" || stack === "") {
      throw new GateError("bad-input", "stack must be a stack name");
    }
    const asked = input.params?.revision;
    if (asked !== undefined && (typeof asked !== "string" || asked === "" || asked.length > 200)) {
      throw new GateError("bad-input", "revision must be a revision id");
    }
    if (rollback && asked === undefined) {
      throw new GateError("bad-input", "stack.rollback needs the revision to return to");
    }
    const ref: StackRef = { host, stack };
    const runner = opts.runners.runnerFor(host, stack);
    if (!runner) {
      throw new GateError(
        "deploy.no_runner",
        `no deploy runner serves ${host}/${stack}; add one to the deploy file (IP_DEPLOY_FILE)`,
      );
    }
    const declared = await readRevision(ref);
    if (!declared) {
      throw new GateError(
        "precheck-failed",
        `no desired-state source holds the declared files of ${host}/${stack}, so there is no revision to deploy`,
      );
    }
    const records = await opts.journal.history(host, stack);
    const succeeded = records.filter((r) => r.outcome === "succeeded");
    const deployed = succeeded[0]?.revision ?? null;
    const target = asked ?? declared.revision;

    if (rollback && !succeeded.some((r) => r.revision === target)) {
      throw new GateError(
        "precheck-failed",
        `revision ${short(target)} was never deployed successfully to ${host}/${stack}; a rollback returns to one that was`,
      );
    }
    // A reconcile (spec 073) asks to redeploy the revision already deployed, to restore what drifted
    // on the host; a plain deploy of the revision a stack already runs stays refused.
    const redeploy = !rollback && input.params?.redeploy === true;
    const requester =
      typeof input.params?.requester === "string" && input.params.requester !== ""
        ? input.params.requester.slice(0, 100)
        : null;
    if (target === deployed && !redeploy) {
      throw new GateError(
        "deploy.up_to_date",
        `${host}/${stack} already runs revision ${short(target)}`,
      );
    }
    // The source must be able to serve the revision to be deployed (a rollback needs history).
    try {
      await filesAt(declared.source, ref, target);
    } catch (e) {
      if (isPortError(e, "Unsupported")) {
        throw new GateError(
          "unsupported",
          `the desired-state source cannot serve revision ${short(target)}: ${kit.errText(e)}`,
        );
      }
      if (isPortError(e, "NotFound")) {
        throw new GateError(
          "precheck-failed",
          `the desired-state source has no revision ${short(target)} of ${host}/${stack}`,
        );
      }
      if (isPortError(e, "Unreachable")) {
        throw new GateError("unreachable", "the desired-state source is unreachable; try again");
      }
      throw e;
    }

    const request: DeployRequest = {
      host,
      stack,
      revision: target,
      previousRevision: deployed,
      kind: rollback ? "rollback" : "deploy",
    };
    let command: string;
    try {
      command = redactSecrets(runner.commandLine(request));
    } catch (e) {
      if (isPortError(e, "Invalid")) throw new GateError("bad-input", kit.errText(e));
      throw e;
    }

    const offered = new Set<DeployPreviewKind>(runner.describe().previews);
    const deadline = new Date(Date.now() + (opts.previewTimeoutMs ?? 60_000));
    const previews: DeployPreview[] = [];
    for (const kind of PREVIEW_ORDER) {
      if (kind === "compose-diff") {
        const p = await composeDiff(declared.source, ref, deployed, target);
        // Offered by the runner or computable from the source: a failure shows only when offered.
        if (p.ok || offered.has("compose-diff")) previews.push(p);
      } else if (offered.has(kind)) {
        previews.push(await runnerPreview(runner, request, kind, deadline));
      }
    }

    const runnerKind = runner.describe().kind;
    if (opts.sandbox?.applies("stack", runnerKind)) {
      let files: readonly StackFile[] = [];
      try {
        files = await filesAt(declared.source, ref, target);
      } catch {
        // The files were readable a moment ago; if not, the check reports it has none.
      }
      const as = files.map((f) => ({ path: f.path, content: f.content }));
      previews.push(
        ...(await opts.sandbox.run(
          {
            family: "stack",
            runner: runnerKind,
            name: `${host}/${stack}`,
            declared: as,
            rendered: as,
          },
          opts.previewTimeoutMs ?? 60_000,
        )),
      );
    }

    const counter = await kit.ensureCounter(counterRef(host, stack));
    const images = await imagesOf(host, stack);
    const fingerprint: StackFingerprint = {
      host,
      stack,
      revision: declared.revision,
      images,
      targetCounter: counter,
    };
    const verb = rollback ? "rolled back to" : "deployed at";
    const runnerId = runner.describe().id;
    return {
      target: {
        kind: "stack",
        host,
        stack,
        revision: target,
        previousRevision: deployed,
        vmid: null,
      },
      vmid: null,
      params: {
        revision: target,
        ...(redeploy ? { redeploy: true } : {}),
        ...(requester === null ? {} : { requester }),
      },
      steps: [
        newStep(0, rollback ? "stack.rollback" : "stack.deploy", {
          revision: target,
          previousRevision: deployed,
          runnerId,
          command,
        }),
      ],
      fingerprint,
      destructive: false,
      brief: {
        title: rollback ? `Roll ${stack} back on ${host}` : `Deploy ${stack} on ${host}`,
        sentence: rollback
          ? `Returns the stack ${stack} on ${host} to an earlier revision through ${runnerId}.`
          : `Deploys the declared revision of the stack ${stack} on ${host} through ${runnerId}.`,
        facts: [
          { label: "Stack", value: stack, detail: `On ${host}` },
          {
            label: rollback ? "Rolls back to" : "Deploys",
            value: `Revision ${short(target)}`,
          },
          {
            label: "Now running",
            value: deployed === null ? "Nothing deployed yet" : `Revision ${short(deployed)}`,
          },
          { label: "Runner", value: runnerId },
          {
            label: "Effect",
            value: "Services whose definition changed are recreated; connections to them drop",
          },
        ],
      },
      expectedResult:
        `Stack ${stack} on ${host} is ${verb} revision ${short(target)}` +
        `${deployed === null ? "" : ` (now ${short(deployed)})`} by runner ${runnerId}. ` +
        `Services whose definition changed are recreated, so connections to them drop. ` +
        `The runner's events stream into the plan's log and the deploy is recorded.`,
      previews,
    };
  };

  /** One stream of runner events into the step's task log and the deploy record. */
  const openStream = (plan: PlanRecord, step: PlanStep, recordId: string) => {
    const id = taskLogId(plan.id, step.index);
    const taskRef = `stack:${targetOf(plan).host}/${targetOf(plan).stack}`;
    let rec: TaskLogRecord | null = null;
    let stored = 0;
    let truncated = false;
    let pending: StoredTaskLogLine[] = [];
    let nextN = 0;
    let total = 0;
    let last: RunnerEventView[] = [];
    let lastFlush = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let chain: Promise<void> = Promise.resolve();

    const write = async (complete: boolean): Promise<void> => {
      const batch = pending;
      pending = [];
      try {
        const now = kit.clock();
        const lines = [...(rec?.lines ?? []), ...batch];
        const out: TaskLogRecord = {
          id,
          version: (rec?.version ?? 0) + 1,
          createdAt: rec?.createdAt ?? now,
          updatedAt: now.toISOString(),
          planId: plan.id,
          step: step.index,
          taskRef,
          lines,
          cursor: lines.length,
          complete,
          truncated,
        };
        if (rec) await kit.store.compareAndSet("task-log", id, rec.version, out);
        else await kit.store.put("task-log", out);
        rec = out;
      } catch {
        // The log never changes an apply's status; the lines of this batch are lost.
      }
      try {
        await opts.journal.progress(recordId, { eventCount: total, lastEvents: last });
      } catch {
        // the deploy record is refreshed again by the next flush and by finish
      }
    };
    const flush = (complete = false): Promise<void> => {
      clearTimeout(timer);
      timer = undefined;
      lastFlush = Date.now();
      chain = chain.then(() => write(complete));
      return chain;
    };

    return {
      /** Writes the empty log, so a reader finds it as soon as the step runs. */
      open: () => flush(false),
      async sink(e: RunnerEventView): Promise<void> {
        total++;
        const text = redactSecrets(e.text).slice(0, LINE_MAX);
        last = [...last, { seq: e.seq, at: e.at, kind: e.kind, text }].slice(-DEPLOY_LAST_EVENTS);
        if (stored < TASK_LOG_MAX_LINES) {
          pending.push({ n: nextN++, text, at: kit.iso() });
          stored++;
        } else {
          truncated = true;
        }
        const wait = FLUSH_MS - (Date.now() - lastFlush);
        if (wait <= 0) await flush(false);
        else if (timer === undefined) {
          timer = setTimeout(() => void flush(false), wait);
          timer.unref?.();
        }
      },
      async close(): Promise<{ eventCount: number; lastEvents: RunnerEventView[] }> {
        await flush(true);
        return { eventCount: total, lastEvents: last };
      },
    };
  };

  return {
    noun: "stack",
    owns: (action) => action === "stack.deploy" || action === "stack.rollback",

    plan: (input) => planFor(input, input.action === "stack.rollback"),

    counterOf(plan) {
      const t = targetOf(plan);
      return counterRef(t.host, t.stack);
    },

    async currentFingerprint(plan): Promise<PlanFingerprint | null> {
      const t = targetOf(plan);
      const declared = await readRevision({ host: t.host, stack: t.stack });
      if (!declared) return null;
      return {
        host: t.host,
        stack: t.stack,
        revision: declared.revision,
        images: await imagesOf(t.host, t.stack),
        targetCounter: await kit.readCounter(counterRef(t.host, t.stack)),
      };
    },

    driftFields: (planned, current) =>
      stackDriftFields(planned as StackFingerprint, current as StackFingerprint | null),

    async runStep(plan, step) {
      const t = targetOf(plan);
      await kit.setStep(plan.id, step.index, { status: "running", startedAt: kit.iso() });
      const taskRef = `stack:${t.host}/${t.stack}`;
      const finish = async (
        status: PlanStep["status"],
        message: string,
      ): Promise<PlanStep["status"]> => {
        await kit.setStep(plan.id, step.index, {
          status,
          taskRef,
          endedAt: kit.iso(),
          message: redactSecrets(message).slice(0, MESSAGE_MAX),
        });
        return status;
      };

      const runner = opts.runners.runnerFor(t.host, t.stack);
      if (!runner) return finish("failed", "no deploy runner serves this stack any more");
      const p = step.params as { revision: string; previousRevision: string | null };
      const req: DeployRequest = {
        host: t.host,
        stack: t.stack,
        revision: p.revision,
        previousRevision: p.previousRevision,
        kind: plan.action === "stack.rollback" ? "rollback" : "deploy",
      };

      let actor: string = plan.requestedBy.kind;
      if (plan.approvalId !== null) {
        const a = await kit.store
          .get<{
            id: string;
            version: number;
            createdAt: Date;
            operator?: { displayName?: string };
          }>("approval", plan.approvalId)
          .catch(() => null);
        if (a?.operator?.displayName) actor = a.operator.displayName;
      }

      let record: DeployRecordView;
      try {
        record = await opts.journal.begin({
          host: t.host,
          stack: t.stack,
          revision: req.revision,
          previousRevision: req.previousRevision,
          runnerId: runner.describe().id,
          kind: req.kind,
          planId: plan.id,
          actor,
          startedAt: kit.iso(),
        });
      } catch (e) {
        return finish(
          "failed",
          `the deploy was not started: it could not be recorded (${kit.errText(e)})`,
        );
      }
      await kit.setStep(plan.id, step.index, { taskRef });
      const stream = openStream(plan, step, record.id);
      await stream.open();

      let result: DeployResult | null = null;
      let status: PlanStep["status"];
      let message: string;
      try {
        result = await runner.deploy(
          req,
          (e) => stream.sink(e),
          new Date(Date.now() + kit.stepDeadlineMs),
        );
        status = result.outcome === "succeeded" ? "succeeded" : "failed";
        message = result.message;
      } catch (e) {
        // A refusal before the run means nothing ran; anything else may have changed the host.
        status = isPortError(e) ? "failed" : "unknown";
        message = `the runner did not finish: ${kit.errText(e)}`;
      }
      const closed = await stream.close();
      try {
        await opts.journal.finish(record.id, {
          outcome: status === "succeeded" ? "succeeded" : "failed",
          finishedAt: kit.iso(),
          eventCount: closed.eventCount,
          lastEvents: closed.lastEvents,
          message: redactSecrets(message),
        });
      } catch {
        // the step and the plan still hold the outcome
      }
      return finish(status, message);
    },

    async recovered(plan) {
      try {
        await opts.journal.abandon(
          plan.id,
          kit.iso(),
          "infra-plane restarted while this deploy was running; check the stack",
        );
      } catch {
        // best effort
      }
    },
  };
};
