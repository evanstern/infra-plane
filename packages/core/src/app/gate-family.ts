// Action families behind the write gate (spec 044, research R4). The gate owns approval, expiry,
// claim, audit and recovery; a family owns what is specific to one kind of target: validating
// params, locating the target and its prechecks, the fingerprint and its drift fields, the
// per-target counter, and running one step. The VM family is the gate's original handling,
// moved behind this interface with no change in behaviour.
import type {
  BackupEstimateView,
  BackupPlanDisks,
  DeployPreview,
  PlanBrief,
  PlanWarning,
} from "@infra-plane/contracts";
import type { PlanFingerprint } from "../domain/fingerprint.js";
import {
  GateError,
  type PlanAction,
  type PlanRecord,
  type PlanStep,
  type PlanTarget,
  type StepKind,
} from "../domain/plan.js";
import { type TaskLogRecord, taskLogId } from "../domain/task-log.js";
import type { RecordStorePort } from "../ports/record-store.js";

/** Identifies the per-target counter row and what it records about its target. */
export interface TargetCounterRef {
  readonly id: string;
  readonly target: Readonly<Record<string, unknown>>;
}

/** What a family decides at plan time; the gate adds identity, approval and expiry. */
export interface PlannedChange {
  readonly target: PlanTarget;
  /** Top-level copy of the VM id for record-store filters; null for a host not on a VM. */
  readonly vmid: number | null;
  readonly params: Readonly<Record<string, unknown>>;
  readonly steps: readonly PlanStep[];
  readonly fingerprint: PlanFingerprint;
  readonly destructive: boolean;
  readonly expectedResult: string;
  /** Spec 140: what a person reads before approving, built from the plan's own data. */
  readonly brief: PlanBrief;
  /** Stack plans (spec 058): the previews the plan shows, stored on the plan record. */
  readonly previews?: readonly DeployPreview[];
  /** Network plans (spec 074): catalog entity keys (`service:<name>`) whose blast radius the plan carries. */
  readonly blastEntities?: readonly string[];
  /** Spec 081 D9: warnings an approval must override. */
  readonly warnings?: readonly PlanWarning[];
  /** Spec 081 D6 and D7: a backup plan's disks and its size estimate. */
  readonly backupDisks?: BackupPlanDisks;
  readonly backupEstimate?: BackupEstimateView;
}

export interface ActionFamily {
  /** The noun used in operator-facing messages: "VM" or "workload". */
  readonly noun: string;
  owns(action: PlanAction): boolean;
  /**
   * Step kinds the gate still runs after an earlier step did not succeed (spec 049). Every other
   * step is skipped then. Absent for the VM and workload families, so their behaviour is unchanged.
   */
  readonly alwaysRun?: readonly StepKind[];
  /**
   * Validate params, check capability, locate the target, run prechecks, capture the fingerprint
   * (creating the target counter) and build the steps. Throws GateError for every refusal.
   */
  plan(input: PlanInput, planId: string): Promise<PlannedChange>;
  /** The target's counter, from a stored plan. */
  counterOf(plan: PlanRecord): TargetCounterRef;
  /** A fresh fingerprint of the target, or null when it is gone. No write happens. */
  currentFingerprint(plan: PlanRecord): Promise<PlanFingerprint | null>;
  /** Names of the fields that differ; ["missing"] when the target is gone. */
  driftFields(planned: PlanFingerprint, current: PlanFingerprint | null): string[];
  /** Runs one step to a final status. Never retries the action call itself. */
  runStep(plan: PlanRecord, step: PlanStep): Promise<PlanStep["status"]>;
  /**
   * Called by start-up recovery for a plan left applying, after its steps were closed, so a family
   * can close what it left open (spec 058: a deploy record still running). Never throws.
   */
  recovered?(plan: PlanRecord): Promise<void>;
}

/** The input of `planChange`, shared by every family. */
export interface PlanInput {
  readonly action: PlanAction;
  readonly vmid?: number;
  readonly host?: string;
  readonly workloadId?: string;
  /** Stack actions (spec 058): with `host`, the stack. */
  readonly stack?: string;
  readonly params?: Readonly<Record<string, unknown>>;
}

/** What the gate lends its families: time, the counters, step writes and error text. */
export interface GateKit {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  readonly iso: () => string;
  readonly stepDeadlineMs: number;
  /** IANA zone the briefs write times in. */
  readonly timeZone: string;
  readonly readCounter: (ref: TargetCounterRef) => Promise<number>;
  readonly ensureCounter: (ref: TargetCounterRef) => Promise<number>;
  readonly setStep: (planId: string, index: number, change: Partial<PlanStep>) => Promise<unknown>;
  readonly errText: (e: unknown) => string;
}

/** The `timeoutSec` param shared by the power and workload actions: an integer from 1 to 600. */
export const timeoutParam = (
  params: Readonly<Record<string, unknown>>,
): { timeoutSec?: number } => {
  const t = params.timeoutSec;
  if (t === undefined) return {};
  if (typeof t !== "number" || !Number.isInteger(t) || t < 1 || t > 600) {
    throw new GateError("bad-input", "timeoutSec must be an integer from 1 to 600");
  }
  return { timeoutSec: t };
};

/**
 * Stores a one-step family's single result line so the task-log read serves it like any step's.
 * The log line never changes an apply's status or outcome: a failed write is swallowed.
 */
export const storeResultLine = async (
  kit: GateKit,
  plan: PlanRecord,
  step: PlanStep,
  taskRef: string,
  text: string,
): Promise<void> => {
  try {
    const now = kit.clock();
    const rec: TaskLogRecord = {
      id: taskLogId(plan.id, step.index),
      version: 1,
      createdAt: now,
      updatedAt: now.toISOString(),
      planId: plan.id,
      step: step.index,
      taskRef,
      lines: [{ n: 0, text, at: now.toISOString() }],
      cursor: 1,
      complete: true,
      truncated: false,
    };
    await kit.store.put("task-log", rec);
  } catch {
    // see above
  }
};
