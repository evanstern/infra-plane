// Operation-level enforcement (ADR-0100 decision 7): what invokeOperation asks the port before an
// operation runs, and which operations an agent key's tier may see at all.
import type { Actor, AuditSurface } from "../../domain/audit.js";
import type { GateError } from "../../domain/plan.js";
import { type AuthzAction, type AuthzContext, ESTATE_RESOURCE } from "../../ports/authorization.js";
import type { AnyOperation, OperationServices } from "../operations/types.js";
import { planResourceKey, resourceKeyOfInput } from "./resources.js";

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

export const contextOfOperation = (op: Pick<AnyOperation, "effect" | "hints">): AuthzContext => ({
  effect: op.effect,
  reversible: op.hints?.destructive !== true,
});

export type OperationGuard =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly error: GateError };

/** Asks the authorization service whether this actor may run this operation on this input. */
export const authorizeOperation = async (
  services: Pick<OperationServices, "authz" | "gate">,
  actor: Actor,
  op: AnyOperation,
  input: unknown,
  surface: AuditSurface,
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
  const context = contextOfOperation(op);
  const lists = action === "read" && resource === ESTATE_RESOURCE;
  if (lists && (op.scopeFilter !== undefined || ANY_BINDING_READS.has(op.id))) {
    if (await authz.mayList(actor)) return { allowed: true };
  }
  const d = await authz.check(actor, action, resource, context);
  if (d.decision === "allow") return { allowed: true };
  return {
    allowed: false,
    error: await authz.denied(actor, action, resource, d, { surface, tool: op.id }),
  };
};

/** True when a key's tier lets it see this operation at all (the MCP tools/list filter). */
export const operationVisible = async (
  authz: OperationServices["authz"],
  actor: Actor,
  op: AnyOperation,
): Promise<boolean> => {
  if (!authz?.enforcing || actor.kind !== "agent") return true;
  return authz.tierAllows(actor.keyId, actionOfOperation(op), contextOfOperation(op));
};
