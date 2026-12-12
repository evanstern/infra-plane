// Proxy routes and DNS records (spec 074, contracts/surfaces.md). Operator session only; mounted
// under /api. Each call is audited once by `audited`. Rows hold declared and live text of routes
// and records; no credential is read or returned. Syncs are plans (POST /api/plans, actions
// `route.sync` and `dns.sync`); these routes read only.
//
// GET /api/network/routes?proxy=  → RoutesResponse   (network.routes)
// GET /api/network/records?dns=   → RecordsResponse  (network.records)
//
// With no proxy or DNS instance configured both answer empty rows and no sources.
import {
  type RecordsResponse,
  type RoutesResponse,
  recordsQuerySchema,
  routesQuerySchema,
} from "@infra-plane/contracts";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { parseInput } from "./input.js";

export const networkRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/routes", (c) => {
    const proxy = c.req.query("proxy");
    return audited(
      c,
      "network.routes",
      proxy !== undefined ? { target: { proxy } } : {},
      async () => {
        const q = parseInput(routesQuerySchema, { proxy });
        const { network } = c.get("services");
        const body: RoutesResponse = network
          ? await network.routes(q.proxy)
          : { rows: [], sources: [] };
        return c.json(body);
      },
    );
  });

  r.get("/records", (c) => {
    const dns = c.req.query("dns");
    return audited(c, "network.records", dns !== undefined ? { target: { dns } } : {}, async () => {
      const q = parseInput(recordsQuerySchema, { dns });
      const { network } = c.get("services");
      const body: RecordsResponse = network
        ? await network.records(q.dns)
        : { rows: [], sources: [] };
      return c.json(body);
    });
  });

  return r;
};
