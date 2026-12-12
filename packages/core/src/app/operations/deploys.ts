// The read-only deploy operation (spec 058, FR-008): list_deploys serves the same body as
// GET /api/deploys. It exists only when deploy runners are configured, so otherwise it is left out
// of every tool set (ADR-0022 point 4). Writes go through plan_change (stack.deploy,
// stack.rollback) and an operator's approval; an agent can plan, never apply.
import { z } from "zod";
import { GateError } from "../../domain/plan.js";
import { defineOperation } from "./registry.js";
import { refusalOf } from "./types.js";

export const listDeploys = defineOperation({
  id: "list_deploys",
  description:
    "Lists the deploys of one stack, newest first: revision, previous revision, runner, kind " +
    "(deploy or rollback), outcome (running, succeeded, failed), who, when, the number of runner " +
    "events and the last events. Propose a deploy or rollback with plan_change (stack.deploy, " +
    "stack.rollback); an operator approves it.",
  input: z.object({
    host: z.string().min(1).describe("The runtime host's name."),
    stack: z.string().min(1).describe("The stack's name on that host."),
  }),
  effect: "read",
  requires: { port: "deploys", feature: "configured" },
  hints: { readOnly: true, destructive: false, idempotent: true },
  audit: { target: (a) => ({ host: a.host, stack: a.stack }) },
  evidence: { target: (a) => `deploys of ${a.host}/${a.stack}` },
  run: async ({ services }, { host, stack }) => {
    if (!services.deploys) {
      throw refusalOf(new GateError("unsupported", "Deploy runners are not configured."));
    }
    return { deploys: await services.deploys.list(host, stack) };
  },
});
