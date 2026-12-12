// Restore proof (spec 030, data-model "RestoreProof"): an operator's record that a backup was
// restored and checked. Append-only; a correction is a new proof.
import type { StoredRecord } from "../ports/record-store.js";
import type { Actor } from "./audit.js";
import { newId } from "./ids.js";
import { GateError } from "./plan.js";
import { redactSecrets } from "./redact.js";

/** Limits on the free-text fields (data-model). */
export const PROOF_LIMITS = { restoredTo: 200, checks: 2000, evidence: 10000 } as const;

export type ProofOutcome = "passed" | "failed";

/** Who wrote a proof: an operator, or (spec 049) a restore drill, named by the plan that ran it. */
export type ProofAuthor =
  | { readonly kind: "operator"; readonly actor: string }
  | { readonly kind: "drill"; readonly planId: string };

export interface RestoreProof extends StoredRecord {
  /** `urn:infra-plane:restore-proof:<uuid>`. */
  readonly id: string;
  /** Record version, always 1. */
  readonly version: 1;
  readonly createdAt: Date;
  /** `vm:<vmid>` or `service:<name>`; top-level so `where` filters work. */
  readonly subject: string;
  readonly backupSourceName: string;
  readonly backupId: string;
  /** Copied at recording so the proof survives pruning at the source (FR-020). */
  readonly backupAt: Date;
  readonly performedAt: Date;
  readonly restoredTo: string;
  readonly checks: string;
  readonly outcome: ProofOutcome;
  readonly evidence: string;
  readonly author: ProofAuthor;
}

/** What an operator supplies. `performedAt` may arrive as an ISO-8601 string. */
export interface RecordProofInput {
  readonly backupSourceName: string;
  readonly backupId: string;
  readonly performedAt: Date | string;
  readonly restoredTo: string;
  readonly checks: string;
  readonly outcome: ProofOutcome;
  readonly evidence: string;
}

/** Stores may return a Date field as an ISO string; read both forms as a Date. */
export const asDate = (v: Date | string): Date => (v instanceof Date ? v : new Date(v));

const text = (name: string, v: unknown, max: number, required: boolean): string => {
  if (typeof v !== "string") throw new GateError("bad-input", `${name} must be text`);
  if (required && v.trim() === "") throw new GateError("bad-input", `${name} must not be empty`);
  if (v.length > max) {
    throw new GateError("bad-input", `${name} must be at most ${max} characters`);
  }
  return v;
};

export interface ValidatedProofInput {
  readonly backupSourceName: string;
  readonly backupId: string;
  readonly performedAt: Date;
  readonly restoredTo: string;
  readonly checks: string;
  readonly outcome: ProofOutcome;
  readonly evidence: string;
}

/**
 * Checks everything that needs no source read: field types, text limits, outcome, and that
 * `performedAt` is a valid time that is not after `now`. Throws GateError("bad-input").
 */
export const validateProofInput = (input: RecordProofInput, now: Date): ValidatedProofInput => {
  const sourceName = text("backupSourceName", input.backupSourceName, 200, true);
  const backupId = text("backupId", input.backupId, 2000, true);
  const restoredTo = text("restoredTo", input.restoredTo, PROOF_LIMITS.restoredTo, true);
  const checks = text("checks", input.checks, PROOF_LIMITS.checks, true);
  const evidence = text("evidence", input.evidence, PROOF_LIMITS.evidence, false);
  if (input.outcome !== "passed" && input.outcome !== "failed") {
    throw new GateError("bad-input", "outcome must be passed or failed");
  }
  const performedAt = asDate(input.performedAt);
  if (Number.isNaN(performedAt.getTime())) {
    throw new GateError("bad-input", "performedAt must be an ISO-8601 date-time");
  }
  if (performedAt.getTime() > now.getTime()) {
    throw new GateError("bad-input", "performedAt must not be in the future");
  }
  return {
    backupSourceName: sourceName,
    backupId,
    performedAt,
    restoredTo,
    checks,
    outcome: input.outcome,
    evidence,
  };
};

/**
 * Builds the record. Redacts every free-text field with the task-log redactor. Throws
 * GateError("bad-input") when `performedAt` is before the backup it proves, and
 * GateError("not-operator") for any actor but an operator.
 */
export const buildRestoreProof = (args: {
  readonly actor: Actor;
  readonly subject: string;
  readonly input: ValidatedProofInput;
  readonly backupAt: Date;
  readonly now: Date;
}): RestoreProof => {
  const { actor, subject, input, backupAt, now } = args;
  if (actor.kind !== "operator") {
    throw new GateError("not-operator", "only an operator can record a restore proof");
  }
  if (input.performedAt.getTime() < backupAt.getTime()) {
    throw new GateError("bad-input", "performedAt must not be before the backup was made");
  }
  return {
    id: newId("restore-proof"),
    version: 1,
    createdAt: now,
    subject,
    backupSourceName: input.backupSourceName,
    backupId: input.backupId,
    backupAt,
    performedAt: input.performedAt,
    restoredTo: redactSecrets(input.restoredTo),
    checks: redactSecrets(input.checks),
    outcome: input.outcome,
    evidence: redactSecrets(input.evidence),
    author: { kind: "operator", actor: actor.subject },
  };
};

/**
 * Builds the proof a restore drill writes (spec 049 D5). The author is the drill's plan; the
 * operator approved that plan, so no operator is needed here. The same limits and redaction as an
 * operator's proof apply, and the free text is cut to fit rather than refused, since a drill's
 * output is bounded by the checks, not typed by a person.
 */
export const buildDrillProof = (args: {
  readonly planId: string;
  readonly subject: string;
  readonly input: ValidatedProofInput;
  readonly backupAt: Date;
  readonly now: Date;
}): RestoreProof => {
  const { planId, subject, input, backupAt, now } = args;
  const fit = (s: string, max: number): string => redactSecrets(s).slice(0, max);
  return {
    id: newId("restore-proof"),
    version: 1,
    createdAt: now,
    subject,
    backupSourceName: input.backupSourceName,
    backupId: input.backupId,
    backupAt,
    performedAt: input.performedAt,
    restoredTo: fit(input.restoredTo, PROOF_LIMITS.restoredTo),
    checks: fit(input.checks, PROOF_LIMITS.checks),
    outcome: input.outcome,
    evidence: fit(input.evidence, PROOF_LIMITS.evidence),
    author: { kind: "drill", planId },
  };
};
