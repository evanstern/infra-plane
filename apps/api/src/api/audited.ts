// The UI surface's audit wrapper, shared by every /api route that runs an operation.
// Each call writes exactly one audit entry: succeeded, refused (a GateError, with its reason and
// registry code and status) or failed (anything else, rethrown).
import {
  type Actor,
  type AuditKind,
  isAlertsError,
  isGateError,
  isQaError,
  isTimelineError,
  ProvisioningError,
} from "@infra-plane/core";
import type { Context } from "hono";
import { operatorActor } from "../auth/session.js";
import type { ApiEnv } from "../env.js";
import { sendError } from "../errors.js";
import { isInputError } from "./input.js";

export interface AuditedOpts {
  readonly target?: Readonly<Record<string, unknown>> | null;
  readonly planId?: string | null;
  readonly args?: unknown;
  /**
   * Overrides the kind derived from the request method (GET and HEAD are reads, everything else
   * is a change); for a route where the method misleads, such as a POST that only looks.
   */
  readonly kind?: AuditKind;
}

/** Spec 101 D1: a GET or HEAD request only looks; every other method changes something. */
export const auditKindOfMethod = (method: string): AuditKind => {
  const m = method.toUpperCase();
  return m === "GET" || m === "HEAD" ? "read" : "change";
};

/** Runs one UI operation and writes exactly one audit entry for it. */
export const audited = async (
  c: Context<ApiEnv>,
  tool: string,
  opts: AuditedOpts,
  /** `produced.planId` lets an operation that creates a plan link its entry to it. */
  fn: (
    actor: Actor,
    produced: {
      planId?: string;
      target?: Readonly<Record<string, unknown>>;
      /** Extra audit args, merged over the call's own (for example a self-approval flag). */
      args?: Readonly<Record<string, unknown>>;
    },
  ) => Promise<Response>,
): Promise<Response> => {
  const { audit } = c.get("services");
  const actor = operatorActor(c.get("session"));
  const base = {
    actor,
    surface: "ui" as const,
    tool,
    kind: opts.kind ?? auditKindOfMethod(c.req.method),
    target: opts.target ?? null,
    planId: opts.planId ?? null,
    args: opts.args ?? null,
  };
  try {
    const produced: {
      planId?: string;
      target?: Readonly<Record<string, unknown>>;
      args?: Readonly<Record<string, unknown>>;
    } = {};
    const res = await fn(actor, produced);
    await audit.record({
      ...base,
      ...(produced.planId ? { planId: produced.planId } : {}),
      ...(produced.target ? { target: produced.target } : {}),
      ...(produced.args
        ? {
            args: {
              ...(typeof base.args === "object" && base.args ? base.args : {}),
              ...produced.args,
            },
          }
        : {}),
      outcome: "succeeded",
    });
    return res;
  } catch (err) {
    if (isInputError(err)) {
      await audit.record({ ...base, outcome: "refused", reason: err.message });
      return sendError(c, "bad-input", err.message, err.details);
    }
    if (isGateError(err)) {
      // A denial by the authorization service is audited as `authz.denied` (spec 113 D13).
      const denial =
        err.code === "authz.denied" && err.details !== null && typeof err.details === "object"
          ? {
              tool: "authz.denied",
              target: { ...(err.details as Record<string, unknown>), via: tool },
            }
          : {};
      await audit.record({ ...base, ...denial, outcome: "refused", reason: err.message });
      return sendError(c, err.code, err.message, err.details);
    }
    if (err instanceof ProvisioningError) {
      await audit.record({ ...base, outcome: "refused", reason: err.message });
      return sendError(
        c,
        err.code,
        err.message,
        err.field !== null ? { field: err.field } : undefined,
      );
    }
    if (isQaError(err)) {
      await audit.record({ ...base, outcome: "refused", reason: err.message });
      return sendError(c, err.code, err.message);
    }
    if (isAlertsError(err)) {
      await audit.record({ ...base, outcome: "refused", reason: err.message });
      return sendError(c, err.code, err.message);
    }
    if (isTimelineError(err)) {
      await audit.record({ ...base, outcome: "refused", reason: err.message });
      return sendError(c, err.code, err.message);
    }
    await audit.record({
      ...base,
      outcome: "failed",
      reason: err instanceof Error ? err.message : "failed",
    });
    throw err;
  }
};
