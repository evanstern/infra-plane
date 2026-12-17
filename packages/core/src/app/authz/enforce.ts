// Operation-level enforcement (ADR-0100 decision 7): what invokeOperation asks the port before an
// operation runs, and which operations an agent key's tier may see at all.
import type { Actor, AuditSurface } from "../../domain/audit.js";
import type { GateError } from "../../domain/plan.js";
import {
  type AuthzAction,
  type AuthzContext,
  type AuthzToolAction,
  ESTATE_RESOURCE,
} from "../../ports/authorization.js";
import type { AnyOperation, OperationServices } from "../operations/types.js";
import { planResourceKey, resourceKeyOfInput } from "./resources.js";
import { type CedarType, cedarTypeOfInput, projectInput } from "./tool-schema.js";

/** Operations that create or apply a plan: their action is a plan action, not `change`. */
const PLAN_OPERATION_ACTIONS: Readonly<Record<string, AuthzAction>> = {
  plan_change: "plan.propose",
  propose_disk_grow: "plan.propose",
  propose_remount: "plan.propose",
  apply_change: "plan.apply",
};

/** Read operations every bound principal may call, whatever the scope: they name no estate data. */
const ANY_BINDING_READS: ReadonlySet<string> = new Set(["whoami"]);

export const actionOfOperation = (op: Pick<AnyOperation, "id" | "effect">): AuthzAction =>
  PLAN_OPERATION_ACTIONS[op.id] ??
  (op.effect === "record" ? "record" : op.effect === "change" ? "change" : "read");

/** The action one call of this operation is decided with (ADR-0133 decisions 1 and 5). */
export const toolActionOf = (op: Pick<AnyOperation, "id" | "effect" | "ext">): AuthzToolAction =>
  op.ext === undefined ? `tool:${op.id}` : op.effect === "change" ? "ext.change" : "ext.read";

/** One generated Cedar action: a registry operation inside its coarse group. */
export interface ToolActionSpec {
  readonly id: string;
  /** `tool:<id>`. */
  readonly action: string;
  readonly group: AuthzAction;
  /** The type of `context.input`; null when the input cannot be typed. */
  readonly input: CedarType | null;
  readonly omitted: readonly string[];
}

/** The action specs of the operations that are in the static registry (never pass-through tools). */
export const toolActionSpecs = (ops: readonly AnyOperation[]): ToolActionSpec[] =>
  ops
    .filter((op) => op.ext === undefined)
    .map((op) => {
      const t = cedarTypeOfInput(op.input);
      return {
        id: op.id,
        action: `tool:${op.id}`,
        group: actionOfOperation(op),
        input: t.type,
        omitted: t.omitted,
      };
    });

export const contextOfOperation = (op: Pick<AnyOperation, "effect" | "hints">): AuthzContext => ({
  effect: op.effect,
  reversible: op.hints?.destructive !== true,
});

const inputTypes = new WeakMap<object, CedarType | null>();

/** The context of one call (ADR-0133 decisions 3 to 5): the operation's facts, its typed input, taint. */
export const callContextOf = (
  op: AnyOperation,
  input: unknown,
  taint: "clean" | "tainted" = "clean",
): AuthzContext => {
  const base: AuthzContext = { ...contextOfOperation(op), taint };
  if (op.ext !== undefined) return { ...base, server: op.ext.server, tool: op.ext.tool };
  let type = inputTypes.get(op);
  if (type === undefined) {
    type = cedarTypeOfInput(op.input).type;
    inputTypes.set(op, type);
  }
  if (type === null) return base;
  const projected = projectInput(type, input);
  return projected === undefined
    ? base
    : { ...base, input: projected as Readonly<Record<string, unknown>> };
};

/** What a decision that allowed the call also says (spec 172 D8, D9). */
export interface GuardDecision {
  /** The action the call was decided with (`tool:<id>`, `ext.read`, `ext.change`). */
  readonly action: string;
  readonly resource: string;
  readonly policyIds: readonly string[];
  /** Log-only policies that would have denied it; the call goes ahead. */
  readonly wouldDeny?: readonly string[];
}

export type OperationGuard =
  | { readonly allowed: true; readonly decision?: GuardDecision }
  | { readonly allowed: false; readonly error: GateError };

/** Asks the authorization service whether this actor may run this operation on this input. */
export const authorizeOperation = async (
  services: Pick<OperationServices, "authz" | "gate">,
  actor: Actor,
  op: AnyOperation,
  input: unknown,
  surface: AuditSurface,
  /** The turn's taint so far (spec 173 D7); `clean` outside a turn. */
  taint: "clean" | "tainted" = "clean",
): Promise<OperationGuard> => {
  const authz = services.authz;
  if (!authz?.enforcing) return { allowed: true };
  const action = actionOfOperation(op);
  let resource = resourceKeyOfInput(input);
  const planId = (input as { planId?: unknown } | null)?.planId;
  if (typeof planId === "string") {
    try {
      resource = planResourceKey(await services.gate.getPlan(planId));
    } catch {
      resource = ESTATE_RESOURCE;
    }
  }
  const context = callContextOf(op, input, taint);
  const lists = action === "read" && resource === ESTATE_RESOURCE;
  if (lists && (op.scopeFilter !== undefined || ANY_BINDING_READS.has(op.id))) {
    if (await authz.mayList(actor)) {
      return {
        allowed: true,
        decision: { action: toolActionOf(op), resource, policyIds: [] },
      };
    }
  }
  const d = await authz.check(actor, toolActionOf(op), resource, context, action);
  if (d.decision === "allow") {
    return {
      allowed: true,
      decision: {
        action: toolActionOf(op),
        resource,
        policyIds: d.policyIds,
        ...(d.wouldDeny ? { wouldDeny: d.wouldDeny.policyIds } : {}),
      },
    };
  }
  // The refusal text and the `authz.denied` row name the coarse action, as they always have.
  return {
    allowed: false,
    error: await authz.denied(actor, action, resource, d, { surface, tool: op.id }),
  };
};

/**
 * True when this caller may be offered the operation (the MCP and chat tools/list filter): an agent
 * key's tier first (ADR-0100 decision 5), then policy, with `context.input` absent (ADR-0133
 * decision 6). A call to a tool that is offered can still be refused by its arguments.
 */
export const operationVisible = async (
  authz: OperationServices["authz"],
  actor: Actor,
  op: AnyOperation,
): Promise<boolean> => {
  if (!authz?.enforcing) return true;
  const group = actionOfOperation(op);
  if (
    actor.kind === "agent" &&
    !(await authz.tierAllows(actor.keyId, group, contextOfOperation(op)))
  ) {
    return false;
  }
  return authz.toolAllowed(actor, toolActionOf(op), group, callContextOf(op, undefined));
};

/** The operations this caller may be offered, in order. */
export const visibleOperations = async (
  authz: OperationServices["authz"],
  actor: Actor,
  ops: readonly AnyOperation[],
): Promise<AnyOperation[]> => {
  if (!authz?.enforcing) return [...ops];
  const out: AnyOperation[] = [];
  for (const op of ops) if (await operationVisible(authz, actor, op)) out.push(op);
  return out;
};
