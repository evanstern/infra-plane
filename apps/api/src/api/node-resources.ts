// Node resource views (spec 106, ADR-0090). Operator session only; mounted under /api/nodes.
//
// GET /api/nodes/:node/resources                       → allocation (get_node_resources)
// GET /api/nodes/:node/metrics?timeframe=hour|day|week → metric series (get_node_metrics)
//
// Each answers `{ supported: true, ...view }` or `{ supported: false, reason }` (a missing
// capability is stated, never an error); an unknown node is 404. Every read is audited as the
// operation of the same name.
import { metricsQuerySchema, nodeRefRequestSchema } from "@infra-plane/contracts";
import { createNodeResourcesService, type ViewResult } from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { parseInput } from "./input.js";

const flat = <T extends object>(r: ViewResult<T>) =>
  r.supported
    ? { supported: true as const, ...r.value }
    : { supported: false as const, reason: r.reason };

export const nodeResourceRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/:node/resources", async (c) => {
    const raw = c.req.param("node");
    return audited(
      c,
      "get_node_resources",
      { target: { node: raw }, args: { node: raw } },
      async () => {
        const { node } = parseInput(nodeRefRequestSchema, { node: raw });
        const service = createNodeResourcesService({
          hypervisor: c.get("services").hypervisor,
        });
        return c.json(flat(await service.resources(node)));
      },
    );
  });

  r.get("/:node/metrics", async (c) => {
    const raw = c.req.param("node");
    return audited(
      c,
      "get_node_metrics",
      { target: { node: raw }, args: { node: raw, timeframe: c.req.query("timeframe") } },
      async () => {
        const { node } = parseInput(nodeRefRequestSchema, { node: raw });
        const q = parseInput(metricsQuerySchema, c.req.query());
        const service = createNodeResourcesService({
          hypervisor: c.get("services").hypervisor,
        });
        return c.json(flat(await service.metrics(node, q.timeframe)));
      },
    );
  });

  return r;
};
