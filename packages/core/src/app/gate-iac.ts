// The IaC apply family (spec 076, ADR-0064): `iac.apply` runs one saved plan of an IaC workspace.
// Plan time asks the provisioning service for the apply basis (the checkout must contain the
// merge revision; the runner saves a plan and names its hash), stores the plan table as a preview
// and refuses when nothing would change. The fingerprint is the checkout's HEAD, the saved plan's
// hash and the per-workspace counter: a moved checkout, a replaced plan or an earlier apply all
// show as drift. A plan that destroys or replaces anything is destructive (approved on the plan
// page only) and needs a typed reason. Only an operator applies (the gate checks that).
// Progress goes to the step's task log as names and counts, never values; the saved plan file
// itself never leaves the runner.
import { type DeployPreview, formatIacPlanTable, isIacPlanAction } from "@infra-plane/contracts";
import {
  type IacFingerprint,
  iacDriftFields,
  type PlanFingerprint,
} from "../domain/fingerprint.js";
import {
  GateError,
  type IacPlanTarget,
  isIacTarget,
  newStep,
  type PlanRecord,
  type PlanStep,
} from "../domain/plan.js";
import { redactSecrets } from "../domain/redact.js";
import {
  type StoredTaskLogLine,
  TASK_LOG_MAX_LINES,
  type TaskLogRecord,
  taskLogId,
} from "../domain/task-log.js";
import type { IacPlanHandle, IacProgressEvent } from "../ports/iac-runner.js";
import type {
  ActionFamily,
  GateKit,
  PlanInput,
  PlannedChange,
  TargetCounterRef,
} from "./gate-family.js";
import { ProvisioningError } from "./provisioning/render.js";
import type { ProvisioningService } from "./provisioning/service.js";
import type { SandboxChecks, SandboxFile } from "./sandbox/checks.js";

/** What the family needs of the provisioning service. */
export type IacApplies = Pick<
  ProvisioningService,
  "applyBasis" | "applySavedPlan" | "discardPlan" | "headOf" | "recordApply"
>;

export interface IacGateOptions {
  readonly provisioning: IacApplies;
  /**
   * The sandbox check (spec 181 D8). It runs only with `sandboxFiles` too: the files of the
   * workspace at the plan's revision, as the checkout holds them. Absent: no preview is added.
   */
  readonly sandbox?: SandboxChecks;
  readonly sandboxFiles?: (workspace: string, revision: string) => Promise<readonly SandboxFile[]>;
  /** How long the check may take. Default 60 s. */
  readonly previewTimeoutMs?: number;
}

const PREVIEW_MAX = 200_000;

const counterRef = (workspace: string): TargetCounterRef => ({
  id: `urn:infra-plane:target-counter:iac:${encodeURIComponent(workspace)}`,
  target: { kind: "iac", workspace },
});

const GATE_CODES = new Set(["iac.behind", "iac.plan_failed", "iac.apply_unsupported"]);

/** The service refuses with registry codes; the gate speaks GateError. */
const asGateError = (e: unknown): unknown => {
  if (e instanceof ProvisioningError) {
    return new GateError(
      GATE_CODES.has(e.code) ? (e.code as "iac.behind") : "bad-input",
      redactSecrets(e.message),
    );
  }
  return e;
};

interface StepParams {
  readonly workspace: string;
  readonly revision: string;
  readonly head: string;
  readonly handle: IacPlanHandle;
  readonly proposalId: string | null;
}

const stepParams = (step: PlanStep): StepParams => step.params as unknown as StepParams;

export const createIacFamily = (kit: GateKit, opts: IacGateOptions | undefined): ActionFamily => {
  const need = (): IacApplies => {
    if (!opts) {
      throw new GateError("unsupported", "applying IaC changes is not configured");
    }
    return opts.provisioning;
  };

  const targetOf = (plan: PlanRecord): IacPlanTarget => {
    if (!isIacTarget(plan.target)) throw new Error(`plan ${plan.id} is not an IaC plan`);
    return plan.target;
  };

  const fingerprintOf = (
    workspace: string,
    revision: string,
    planHash: string,
    counter: number,
  ): IacFingerprint => ({ workspace, revision, planHash, targetCounter: counter });

  /** One stream of runner events into the step's task log. */
  const openStream = (plan: PlanRecord, step: PlanStep, taskRef: string) => {
    const id = taskLogId(plan.id, step.index);
    let rec: TaskLogRecord | null = null;
    let nextN = 0;
    let truncated = false;
    let pending: StoredTaskLogLine[] = [];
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
        // The log never changes an apply's status.
      }
    };
    const push = (text: string): void => {
      if (nextN >= TASK_LOG_MAX_LINES) {
        truncated = true;
        return;
      }
      pending.push({ n: nextN++, text: redactSecrets(text).slice(0, 500), at: kit.iso() });
      chain = chain.then(() => write(false));
    };
    return {
      event(e: IacProgressEvent): void {
        const what = e.addr ? ` ${e.addr}` : "";
        const act = e.action ? ` (${e.action})` : "";
        if (e.kind === "summary" && e.counts) {
          const c = e.counts;
          push(`summary: ${c.add} added, ${c.change} changed, ${c.destroy} destroyed`);
        } else {
          push(`${e.kind}${what}${act}`);
        }
      },
      line: push,
      async close(): Promise<void> {
        chain = chain.then(() => write(true));
        await chain;
      },
    };
  };

  return {
    noun: "workspace",
    owns: (action) => isIacPlanAction(action),

    async plan(input: PlanInput): Promise<PlannedChange> {
      const svc = need();
      if (input.vmid !== undefined || input.host !== undefined || input.workloadId !== undefined) {
        throw new GateError(
          "bad-input",
          "iac.apply takes params.proposal, or params.workspace and params.revision",
        );
      }
      const p = input.params ?? {};
      const proposal = typeof p.proposal === "string" && p.proposal !== "" ? p.proposal : undefined;
      const workspace =
        typeof p.workspace === "string" && p.workspace !== "" ? p.workspace : undefined;
      const revision = typeof p.revision === "string" && p.revision !== "" ? p.revision : undefined;
      if (proposal === undefined && (workspace === undefined || revision === undefined)) {
        throw new GateError(
          "bad-input",
          "iac.apply takes params.proposal, or params.workspace and params.revision",
        );
      }
      const deadline = new Date(Date.now() + kit.stepDeadlineMs);
      let basis: Awaited<ReturnType<IacApplies["applyBasis"]>>;
      try {
        basis = await svc.applyBasis(
          proposal !== undefined
            ? { proposal }
            : { workspace: workspace as string, revision: revision as string },
          deadline,
        );
      } catch (e) {
        throw asGateError(e);
      }
      const risky = basis.summary.risky;
      const reason = typeof p.reason === "string" ? p.reason.trim() : "";
      if (risky && reason === "") {
        await svc.discardPlan(basis.workspace, basis.handle);
        throw new GateError(
          "bad-input",
          "this plan destroys or replaces resources: give a reason in params.reason",
        );
      }
      const counter = await kit.ensureCounter(counterRef(basis.workspace));
      const table = formatIacPlanTable(basis.summary.changes);
      const text = table.length > PREVIEW_MAX ? table.slice(0, PREVIEW_MAX) : table;
      const preview: DeployPreview = {
        kind: "iac-plan",
        ok: true,
        text,
        error: null,
        truncated: table.length > PREVIEW_MAX,
      };
      const previews: DeployPreview[] = [preview];
      if (opts?.sandbox?.applies("iac") && opts.sandboxFiles) {
        let files: readonly SandboxFile[] = [];
        try {
          files = await opts.sandboxFiles(basis.workspace, basis.head);
        } catch {
          // No files: the check reports it has none to check.
        }
        previews.push(
          ...(await opts.sandbox.run(
            { family: "iac", name: basis.workspace, declared: files, rendered: files },
            opts.previewTimeoutMs ?? 60_000,
          )),
        );
      }
      const c = basis.summary.counts;
      const counts = `${c.add} to add, ${c.change} to change, ${c.destroy} to destroy, ${c.replace} to replace`;
      const name = basis.proposal?.name ?? basis.workspace;
      const target: IacPlanTarget = {
        kind: "iac",
        workspace: basis.workspace,
        revision: basis.targetRevision,
        ...(basis.proposal ? { proposalId: basis.proposal.id } : {}),
        name,
        vmid: null,
      };
      return {
        target,
        vmid: null,
        params: {
          ...(proposal !== undefined ? { proposal } : { workspace, revision }),
          ...(reason !== "" ? { reason } : {}),
        },
        steps: [
          newStep(0, "iac.apply", {
            workspace: basis.workspace,
            revision: basis.targetRevision,
            head: basis.head,
            handle: basis.handle,
            proposalId: basis.proposal?.id ?? null,
          }),
        ],
        fingerprint: fingerprintOf(basis.workspace, basis.head, basis.handle.hash, counter),
        destructive: risky,
        brief: {
          title: `Apply the changes to ${name}`,
          sentence: `Applies the saved infrastructure plan of ${basis.workspace} exactly as shown.`,
          facts: [
            { label: "Workspace", value: basis.workspace, detail: `Revision ${basis.head}` },
            { label: "Adds", value: `${c.add}` },
            { label: "Changes", value: `${c.change}` },
            {
              label: "Destroys or replaces",
              value: `${c.destroy + c.replace}`,
              ...(risky && reason !== "" ? { detail: `Reason: ${reason}` } : {}),
            },
            {
              label: "Checked again",
              value: "Refused if the checkout, the plan or the workspace changes first",
            },
          ],
        },
        expectedResult:
          `The saved plan of workspace ${basis.workspace} is applied at revision ${basis.head} (${counts}). ` +
          (risky
            ? `It destroys or replaces resources and is approved on the plan page only. `
            : "") +
          `The plan runs exactly as shown; if the checkout, the plan or the workspace changes first, the apply is refused.`,
        previews,
      };
    },

    counterOf(plan) {
      return counterRef(targetOf(plan).workspace);
    },

    async currentFingerprint(plan): Promise<PlanFingerprint | null> {
      const t = targetOf(plan);
      const planned = plan.fingerprint as IacFingerprint;
      const head = await need().headOf(t.workspace);
      if (head === null) return null;
      const step = plan.steps[0];
      const hash = step ? stepParams(step).handle.hash : planned.planHash;
      return fingerprintOf(t.workspace, head, hash, await kit.readCounter(counterRef(t.workspace)));
    },

    driftFields: (planned, current) =>
      iacDriftFields(planned as IacFingerprint, current as IacFingerprint | null),

    async runStep(plan, step: PlanStep) {
      const t = targetOf(plan);
      const sp = stepParams(step);
      const taskRef = `iac:${t.workspace}`;
      await kit.setStep(plan.id, step.index, { status: "running", startedAt: kit.iso() });
      const stream = openStream(plan, step, taskRef);
      const finish = async (
        status: PlanStep["status"],
        text: string,
      ): Promise<PlanStep["status"]> => {
        const line = redactSecrets(text).slice(0, 500);
        stream.line(line);
        await stream.close();
        await kit.setStep(plan.id, step.index, {
          status,
          taskRef,
          endedAt: kit.iso(),
          message: line,
        });
        return status;
      };
      const svc = need();
      let result: Awaited<ReturnType<IacApplies["applySavedPlan"]>>;
      try {
        result = await svc.applySavedPlan(
          t.workspace,
          sp.handle,
          new Date(Date.now() + kit.stepDeadlineMs),
          (e) => stream.event(e),
        );
      } catch (e) {
        return finish("unknown", `the apply did not finish: ${kit.errText(e)}`);
      }
      try {
        await svc.recordApply({
          planId: plan.id,
          workspace: t.workspace,
          revision: sp.head,
          planHash: sp.handle.hash,
          proposalId: sp.proposalId,
          result,
        });
      } catch (e) {
        return finish(
          result.state === "applied" ? "succeeded" : "failed",
          `applied, but the result could not be recorded: ${kit.errText(e)}`,
        );
      }
      if (result.state === "applied") {
        const c = result.counts;
        return finish(
          "succeeded",
          `applied: ${c.add} added, ${c.change} changed, ${c.destroy} destroyed`,
        );
      }
      return finish("failed", `the apply failed (${result.errorWord})`);
    },

    async recovered(plan) {
      try {
        const step = plan.steps[0];
        if (!step || !opts) return;
        await opts.provisioning.discardPlan(targetOf(plan).workspace, stepParams(step).handle);
      } catch {
        // an undiscarded plan expires on its own
      }
    },
  };
};
