// invokeOperation: the audit wrapper every call goes through (was registerAuditedTool in
// apps/mcp). It parses the input, writes an `allowed` entry before the operation runs (and skips
// the operation if that write fails), then one outcome entry: `succeeded`, `refused` (the
// operation threw OperationRefusal) or `failed`. It returns a discriminated result; the surface
// renders it in its own format.
import type { ErrorCode } from "@infra-plane/contracts";
import type { z } from "zod";
import type {
  Actor,
  AuditAuthz,
  AuditGuard,
  AuditKind,
  AuditSurface,
  AuditVia,
} from "../../domain/audit.js";
import { isPortError, type PortError } from "../../ports/errors.js";
import { authorizeOperation } from "../authz/enforce.js";
import type { TurnGuard } from "../guard/taint.js";
import type { OperationRegistry } from "./registry.js";
import {
  type DisplayHost,
  type EffectClass,
  type OperationCaller,
  type OperationContext,
  OperationRefusal,
  type OperationServices,
} from "./types.js";

/** The registry code for a PortError that escapes an operation (FR-006: this surface's own mapping). */
export const portErrorToolCode = (err: PortError): ErrorCode => {
  switch (err.code) {
    case "Unreachable":
      return "unreachable";
    case "NotFound":
      return "not-found";
    case "Forbidden":
      return "forbidden";
    case "Invalid":
      return "bad-input";
    case "Conflict":
    case "Exists":
    case "VersionConflict":
      return "stale-version";
    case "Unsupported":
      return "unsupported";
  }
};

export type InvokeResult =
  | { readonly kind: "ok"; readonly value: Record<string, unknown> }
  /** The operation refused: `message` is the audit reason and error text, `detail` the sentence. */
  | {
      readonly kind: "refused";
      readonly code: ErrorCode;
      readonly message: string;
      readonly detail: string;
    }
  /** The operation threw something else; `reason` is the raw message, `code` the mapped code. */
  | { readonly kind: "failed"; readonly code: ErrorCode; readonly reason: string }
  /** No authenticated actor on the call; audited as refused. */
  | { readonly kind: "unauthenticated" }
  /** The input did not match the schema; nothing was audited. */
  | { readonly kind: "invalid"; readonly issues: z.core.$ZodIssue[] }
  | { readonly kind: "unknown-operation" };

export interface InvokeOptions {
  readonly services: OperationServices;
  /** An `anonymous` actor means the call carried no credentials. */
  readonly actor: Actor;
  readonly surface: AuditSurface;
  readonly caller?: OperationCaller;
  /** Written onto every entry of the call when set (the chat tool loop, ADR-0023). */
  readonly via?: AuditVia;
  readonly conversationId?: string;
  readonly turnId?: string;
  /** The operator's reason for a confirmed record write; kept on the call's entries (spec 040). */
  readonly reason?: string;
  /** The turn's display state, in the chat tool loop (spec 039). */
  readonly displays?: DisplayHost;
  /** Merged into the audit `target` of every entry of the call (a runbook run's id, spec 118 D9). */
  readonly targetExtra?: Readonly<Record<string, unknown>>;
  /** Called with the id of the call's outcome entry (spec 118 D5). */
  readonly onOutcomeEntry?: (entryId: string) => void;
  /** The chat turn's guard (spec 173): its taint reaches Cedar, the audit rows and plans. */
  readonly turn?: TurnGuard;
}

/** Spec 101 D1: effect classes read and ui only look; record and change write (ADR-0022). */
export const auditKindOfEffect = (effect: EffectClass): AuditKind =>
  effect === "read" || effect === "ui" ? "read" : "change";

export const invokeOperation = async (
  registry: OperationRegistry,
  id: string,
  rawInput: unknown,
  opts: InvokeOptions,
): Promise<InvokeResult> => {
  const op = registry.get(id);
  if (!op) return { kind: "unknown-operation" };
  const parsed = op.input.safeParse(rawInput);
  if (!parsed.success) return { kind: "invalid", issues: parsed.error.issues };
  const input = parsed.data;
  const { audit } = opts.services;
  const withExtra = (t: Readonly<Record<string, unknown>> | null) =>
    opts.targetExtra === undefined ? t : { ...(t ?? {}), ...opts.targetExtra };
  const base = {
    surface: opts.surface,
    tool: op.id,
    kind: auditKindOfEffect(op.effect),
    args: op.audit?.args ? op.audit.args(input) : input,
    target: withExtra(op.audit?.target?.(input) ?? null),
    planId: op.audit?.planId?.(input) ?? null,
    ...(opts.via === undefined ? {} : { via: opts.via }),
    ...(opts.conversationId === undefined ? {} : { conversationId: opts.conversationId }),
    ...(opts.turnId === undefined ? {} : { turnId: opts.turnId }),
    ...(opts.reason === undefined ? {} : { reason: opts.reason }),
  };
  /** The turn's taint and guard verdicts so far, on a row of a guarded turn (spec 173 D7). */
  const guardMark = (): { guard?: AuditGuard } => {
    const g = opts.turn?.auditMark();
    return g ? { guard: g } : {};
  };
  /** The decision's mark on a row (ADR-0133 decision 8); added once the call has been decided. */
  let authzMark: { authz?: AuditAuthz } = {};
  if (opts.actor.kind === "anonymous") {
    await audit.record({
      ...base,
      ...guardMark(),
      actor: opts.actor,
      outcome: "refused",
      reason: "no agent key on the call",
    });
    return { kind: "unauthenticated" };
  }
  // Authorization (ADR-0100): the port decides before anything is written or run. A denial is
  // audited as `authz.denied` with the deciding policy ids and refused here.
  const guard = await authorizeOperation(
    opts.services,
    opts.actor,
    op,
    input,
    opts.surface,
    opts.turn?.taint() ?? "clean",
  );
  if (!guard.allowed) {
    return {
      kind: "refused",
      code: guard.error.code,
      message: guard.error.message,
      detail: guard.error.message,
    };
  }
  if (guard.decision) {
    authzMark = { authz: { decision: "allow", policyIds: [...guard.decision.policyIds] } };
  }
  // A log-only policy that would have denied this call: the call goes ahead, the row says so
  // (ADR-0133 decision 7).
  const would = guard.decision?.wouldDeny;
  if (guard.decision && would && would.length > 0) {
    await audit.record({
      kind: "change",
      actor: opts.actor,
      surface: opts.surface,
      tool: "authz.would_deny",
      target: { action: guard.decision.action, resource: guard.decision.resource, via: op.id },
      args: { action: guard.decision.action, resource: guard.decision.resource, policyIds: would },
      planId: base.planId,
      outcome: "allowed",
      reason: "a log-only policy would have denied this call",
      authz: { decision: "allow", policyIds: [...would] },
      ...guardMark(),
      ...(opts.via === undefined ? {} : { via: opts.via }),
      ...(opts.conversationId === undefined ? {} : { conversationId: opts.conversationId }),
      ...(opts.turnId === undefined ? {} : { turnId: opts.turnId }),
    });
  }
  // Intent first: if the audit log cannot take it, the operation does not run.
  await audit.record({
    ...base,
    ...authzMark,
    ...guardMark(),
    actor: opts.actor,
    outcome: "allowed",
  });
  const ctx: OperationContext = {
    services: opts.services,
    actor: opts.actor,
    ...(opts.via ? { via: opts.via } : {}),
    ...(opts.caller ? { caller: opts.caller } : {}),
    ...(opts.displays ? { displays: opts.displays } : {}),
    ...(opts.turn ? { turn: opts.turn } : {}),
    ...(opts.conversationId ? { conversationId: opts.conversationId } : {}),
    ...(opts.turnId ? { turnId: opts.turnId } : {}),
  };
  try {
    let result = (await op.run(ctx, input)) as Record<string, unknown>;
    // A list a scoped caller may read only in part is cut down to what they may read (spec 113 D9c).
    const authz = opts.services.authz;
    if (authz?.enforcing && op.scopeFilter) {
      result = (await op.scopeFilter(result, (key) =>
        key === null ? authz.canRead(opts.actor, "estate") : authz.canRead(opts.actor, key),
      )) as Record<string, unknown>;
    }
    // An operation that creates a plan (plan_change) links its entry to the new plan.
    const created =
      base.planId === null &&
      typeof result.id === "string" &&
      result.id.startsWith("urn:infra-plane:plan:")
        ? result.id
        : null;
    const done = await audit.record({
      ...base,
      ...(created ? { planId: created } : {}),
      ...(op.audit?.resultTarget
        ? { target: withExtra(op.audit.resultTarget(result)) ?? base.target }
        : {}),
      ...authzMark,
      ...guardMark(),
      actor: opts.actor,
      outcome: "succeeded",
    });
    opts.onOutcomeEntry?.(done.id);
    return { kind: "ok", value: result };
  } catch (err) {
    const refused = err instanceof OperationRefusal;
    const reason = err instanceof Error ? err.message : "tool failed";
    const entry = await audit.record({
      ...base,
      ...authzMark,
      ...guardMark(),
      actor: opts.actor,
      outcome: refused ? "refused" : "failed",
      reason,
    });
    opts.onOutcomeEntry?.(entry.id);
    if (err instanceof OperationRefusal) {
      return { kind: "refused", code: err.code, message: reason, detail: err.detail };
    }
    return { kind: "failed", code: isPortError(err) ? portErrorToolCode(err) : "internal", reason };
  }
};
