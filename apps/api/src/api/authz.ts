// People and access (spec 113 D12). Owner only: the authorization middleware asks for
// `settings.manage` before any of these runs, except `/authz/me`, which every signed-in person may
// ask to learn what to show.
//
// GET    /api/authz               → AuthzOverview (engine, policy files, bindings, people, keys)
// POST   /api/authz/bindings      { principal, role, scope } → 201 AuthzBindingView
// PUT    /api/authz/bindings/:id  { principal, role, scope } → 200 AuthzBindingView
// DELETE /api/authz/bindings/:id  → 204        (the last owner cannot be removed: authz.last_owner)
// POST   /api/authz/check         { principal, action, resource } → CheckAccessResult
// GET    /api/authz/me            → AuthzMe
import {
  type AuthzMe,
  type AuthzOverview,
  authzBindingIdParamSchema,
  authzBindingInputSchema,
  type CheckAccessResult,
  checkAccessRequestSchema,
} from "@infra-plane/contracts";
import { type AuthorizationService, AuthzInputError } from "@infra-plane/core";
import { Hono } from "hono";
import { operatorActor } from "../auth/session.js";
import type { ApiEnv } from "../env.js";
import { sendError } from "../errors.js";
import { audited } from "./audited.js";
import { InputError, parseInput, readBody } from "./input.js";

const asInputError = (err: unknown): unknown =>
  err instanceof AuthzInputError
    ? new InputError(err.message, { issues: [{ path: [], message: err.message }] })
    : err;

const need = (authz: AuthorizationService | undefined): AuthorizationService => {
  if (!authz) throw new Error("authorization is not configured");
  return authz;
};

export const authzRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/me", async (c) => {
    const { authz } = c.get("services");
    const actor = operatorActor(c.get("session"));
    const roles = authz ? await authz.rolesOf(actor) : ["owner" as const];
    const settings =
      authz === undefined ||
      (await authz.check(actor, "settings.manage", "settings")).decision === "allow";
    return c.json({
      engine: authz?.engine ?? "legacy",
      enforcing: authz?.enforcing ?? false,
      settings,
      canChange: roles.includes("owner") || roles.includes("operator"),
      householdOnly: authz ? await authz.householdOnly(actor) : false,
    } satisfies AuthzMe);
  });

  r.get("/", (c) =>
    audited(c, "authz.read", {}, async () => {
      const { authz, agentKeys } = c.get("services");
      const a = need(authz);
      const status = a.status();
      const [bindings, people, keys] = await Promise.all([
        a.listBindings(),
        a.listPeople(),
        agentKeys.list(),
      ]);
      return c.json({
        status: {
          engine: status.engine,
          enforcing: status.enforcing,
          policySources: [...status.policySources],
          policiesValid: status.validation.ok,
          policyErrors: status.validation.errors.map((e) => ({ ...e })),
        },
        bindings: bindings.map((b) => ({
          ...b,
          scope: b.scope === "all" ? ("all" as const) : [...b.scope],
        })),
        people: people.map((p) => ({ ...p, groups: [...p.groups] })),
        agentKeys: keys
          .filter((k) => k.revokedAt === null)
          .map((k) => ({ id: k.id, name: k.name, tier: k.tier })),
      } satisfies AuthzOverview);
    }),
  );

  r.post("/bindings", async (c) => {
    const body = await readBody(c);
    return audited(c, "authz.binding.add", { args: body }, async (actor, produced) => {
      const input = parseInput(authzBindingInputSchema, body);
      try {
        const b = await need(c.get("services").authz).addBinding(
          actor.kind === "operator" ? actor.subject : "unknown",
          input,
        );
        produced.target = { binding: b.id };
        return c.json(b, 201);
      } catch (err) {
        throw asInputError(err);
      }
    });
  });

  r.put("/bindings/:id", async (c) => {
    const body = await readBody(c);
    return audited(c, "authz.binding.update", { args: body }, async (_actor, produced) => {
      const { id } = parseInput(authzBindingIdParamSchema, c.req.param());
      const input = parseInput(authzBindingInputSchema, body);
      produced.target = { binding: id };
      try {
        return c.json(await need(c.get("services").authz).updateBinding(id, input));
      } catch (err) {
        throw asInputError(err);
      }
    });
  });

  r.delete("/bindings/:id", (c) =>
    audited(c, "authz.binding.remove", { target: { binding: c.req.param("id") } }, async () => {
      const { id } = parseInput(authzBindingIdParamSchema, c.req.param());
      await need(c.get("services").authz).removeBinding(id);
      return c.body(null, 204);
    }),
  );

  r.post("/check", async (c) => {
    const body = await readBody(c);
    return audited(c, "authz.check", { args: body }, async () => {
      const input = parseInput(checkAccessRequestSchema, body);
      const res = await need(c.get("services").authz).checkAccess({
        principal: input.principal,
        action: input.action,
        resource: input.resource,
        ...(input.destructive === undefined
          ? {}
          : { context: { effect: "change" as const, destructive: input.destructive } }),
      });
      return c.json({
        decision: res.decision,
        policyIds: [...res.policyIds],
        reason: res.reason,
      } satisfies CheckAccessResult);
    });
  });

  return r;
};
