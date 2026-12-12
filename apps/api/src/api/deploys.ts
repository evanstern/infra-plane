// Deploy history (spec 058, contracts/surfaces.md). Operator session only; mounted under /api. Each
// call is audited once by `audited`. Text here is redacted before it is stored: no schema or code
// path can carry a secret's value.
//
// GET /api/deploys?stack=<host>/<stack> → DeploysResponse (deploys.list): the stack's deploys,
//     newest first, with the runner that serves the stack and the revision the source declares.
//     400 `deploy.bad_entity` for a `stack` that is not `<host>/<stack>`.
//
// Deploy and rollback are plans (POST /api/plans, actions `stack.deploy` and `stack.rollback`);
// this route reads only. With no deploy runner configured it answers an empty list and no runner.
import { type DeploysResponse, deploysQuerySchema } from "@infra-plane/contracts";
import { GateError } from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { parseInput } from "./input.js";

/** Splits `<host>/<stack>`; both parts must be non-empty and the key must hold one slash. */
const splitKey = (key: string): { host: string; stack: string } => {
  const parts = key.split("/");
  const [host, stack] = parts;
  if (parts.length !== 2 || !host || !stack) {
    throw new GateError("deploy.bad_entity", "The stack must be given as <host>/<stack>.");
  }
  return { host, stack };
};

export const deployRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/", (c) => {
    const stackKey = c.req.query("stack");
    return audited(
      c,
      "deploys.list",
      stackKey !== undefined ? { target: { stack: stackKey } } : {},
      async () => {
        const { stack: key } = parseInput(deploysQuerySchema, { stack: stackKey });
        const { host, stack } = splitKey(key);
        const { deploys } = c.get("services");
        const body: DeploysResponse = deploys
          ? { deploys: await deploys.list(host, stack), ...(await deploys.info(host, stack)) }
          : { deploys: [], runner: null, declaredRevision: null, history: null };
        return c.json(body);
      },
    );
  });

  return r;
};
