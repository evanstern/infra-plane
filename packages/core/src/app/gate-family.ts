// Action families behind the write gate (spec 044, research R4). The gate owns approval, expiry,
// claim, audit and recovery; a family owns what is specific to one kind of target: validating
// params, locating the target and its prechecks, the fingerprint and its drift fields, the
// per-target counter, and running one step. The VM family is the gate's original handling,
// moved behind this interface with no change in behaviour.
import type { Fingerprint } from "../domain/fingerprint.js";
import type { PlanAction, PlanRecord, PlanStep, PlanTarget } from "../domain/plan.js";

/** Identifies the per-target counter row and what it records about its target. */
export interface TargetCounterRef {
  readonly id: string;
  readonly target: Readonly<Record<string, unknown>>;
}

/** What a family decides at plan time; the gate adds identity, approval and expiry. */
export interface PlannedChange {
  readonly target: PlanTarget;
  /** Top-level copy of the VM id for record-store filters. */
  readonly vmid: number;
  readonly params: Readonly<Record<string, unknown>>;
  readonly steps: readonly PlanStep[];
  readonly fingerprint: Fingerprint;
  readonly destructive: boolean;
  readonly expectedResult: string;
}

export interface ActionFamily {
  /** The noun used in operator-facing messages: "VM" or "workload". */
  readonly noun: string;
  owns(action: PlanAction): boolean;
  /**
   * Validate params, check capability, locate the target, run prechecks, capture the fingerprint
   * (creating the target counter) and build the steps. Throws GateError for every refusal.
   */
  plan(input: PlanInput, planId: string): Promise<PlannedChange>;
  /** The target's counter, from a stored plan. */
  counterOf(plan: PlanRecord): TargetCounterRef;
  /** A fresh fingerprint of the target, or null when it is gone. No write happens. */
  currentFingerprint(plan: PlanRecord): Promise<Fingerprint | null>;
  /** Names of the fields that differ; ["missing"] when the target is gone. */
  driftFields(planned: Fingerprint, current: Fingerprint | null): string[];
  /** Runs one step to a final status. Never retries the action call itself. */
  runStep(plan: PlanRecord, step: PlanStep): Promise<PlanStep["status"]>;
}

/** The input of `planChange`, shared by every family. */
export interface PlanInput {
  readonly action: PlanAction;
  readonly vmid?: number;
  readonly host?: string;
  readonly workloadId?: string;
  readonly params?: Readonly<Record<string, unknown>>;
}
