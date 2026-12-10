// The UI surface's audit wrapper, shared by every /api route that runs an operation.
// Each call writes exactly one audit entry: succeeded, refused (a GateError, with its reason and
// mapped HTTP status) or failed (anything else, rethrown).
import {
  type Actor,
  type GateError,
  isGateError,
  isQaError,
  type QaError,
} from "@infra-plane/core";
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { operatorActor } from "../auth/session.js";
import type { AppEnv } from "../env.js";

export const STATUS_OF: Record<GateError["code"], ContentfulStatusCode> = {
  not_found: 404,
  bad_input: 422,
  unsupported: 422,
  precheck_failed: 422,
  not_operator: 403,
  not_pending: 409,
  stale_version: 409,
  not_approved: 409,
  rejected: 409,
  expired: 409,
  invalid: 409,
  already_claimed: 409,
  already_applied: 409,
  drift: 409,
  unreachable: 503,
};

/** Cited Q&A refusals: 400, 403, 404 and 409 (contracts/qa-surfaces.md). */
export const QA_STATUS: Record<QaError["code"], ContentfulStatusCode> = {
  bad_input: 400,
  forbidden: 403,
  not_found: 404,
  turn_running: 409,
  turn_limit: 409,
};

export interface AuditedOpts {
  readonly target?: Readonly<Record<string, unknown>> | null;
  readonly planId?: string | null;
  readonly args?: unknown;
}

/** Runs one UI operation and writes exactly one audit entry for it. */
export const audited = async (
  c: Context<AppEnv>,
  tool: string,
  opts: AuditedOpts,
  /** `produced.planId` lets an operation that creates a plan link its entry to it. */
  fn: (
    actor: Actor,
    produced: { planId?: string; target?: Readonly<Record<string, unknown>> },
  ) => Promise<Response>,
): Promise<Response> => {
  const { audit } = c.get("services");
  const actor = operatorActor(c.get("session"));
  const base = {
    actor,
    surface: "ui" as const,
    tool,
    target: opts.target ?? null,
    planId: opts.planId ?? null,
    args: opts.args ?? null,
  };
  try {
    const produced: { planId?: string; target?: Readonly<Record<string, unknown>> } = {};
    const res = await fn(actor, produced);
    await audit.record({
      ...base,
      ...(produced.planId ? { planId: produced.planId } : {}),
      ...(produced.target ? { target: produced.target } : {}),
      outcome: "succeeded",
    });
    return res;
  } catch (err) {
    if (isGateError(err)) {
      await audit.record({ ...base, outcome: "refused", reason: err.message });
      return c.json({ error: err.code, message: err.message }, STATUS_OF[err.code]);
    }
    if (isQaError(err)) {
      await audit.record({ ...base, outcome: "refused", reason: err.message });
      return c.json({ error: err.code, message: err.message }, QA_STATUS[err.code]);
    }
    await audit.record({
      ...base,
      outcome: "failed",
      reason: err instanceof Error ? err.message : "failed",
    });
    throw err;
  }
};
