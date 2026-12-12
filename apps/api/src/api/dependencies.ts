// Dependency map and blast radius reads (spec 055, contracts/surfaces.md). Operator session only
// (the API refuses agent keys; agents use the MCP tools). Mounted at `/api`.
//
// GET /api/dependencies?entity=<key>               → { entity, needs, neededBy, missing }
// GET /api/blast-radius?entity=<key>&action=<plan action> → BlastRadius (action optional)
// GET /api/map                                      → DependencyGraph
//
// A malformed key is 400 `dependencies.bad_entity`, an unknown one 404 `dependencies.not_found`
// (both GateErrors the `audited` wrapper maps to the registry). Each call is audited once.
import {
  blastRadiusQuerySchema,
  dependenciesQuerySchema,
  planActionSchema,
} from "@infra-plane/contracts";
import { GateError } from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { parseInput } from "./input.js";

const unavailable = (): GateError =>
  new GateError("dependencies.not_found", "The dependency map is not available.");

export const dependencyRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/dependencies", (c) => {
    const q = c.req.query();
    return audited(
      c,
      "dependencies.get",
      { target: { entity: q.entity ?? null }, args: q },
      async () => {
        const { entity } = parseInput(dependenciesQuerySchema, q);
        const deps = c.get("services").dependencies;
        if (!deps) throw unavailable();
        return c.json(await deps.dependencies(entity));
      },
    );
  });

  r.get("/blast-radius", (c) => {
    const q = c.req.query();
    return audited(
      c,
      "dependencies.blast",
      { target: { entity: q.entity ?? null }, args: q },
      async () => {
        const query = parseInput(blastRadiusQuerySchema, q);
        const action =
          query.action === undefined ? undefined : parseInput(planActionSchema, query.action);
        const deps = c.get("services").dependencies;
        if (!deps) throw unavailable();
        return c.json(await deps.blastRadius(query.entity, action));
      },
    );
  });

  r.get("/map", (c) =>
    audited(c, "dependencies.map", {}, async () => {
      const deps = c.get("services").dependencies;
      if (!deps) throw unavailable();
      return c.json(await deps.graph());
    }),
  );

  return r;
};
