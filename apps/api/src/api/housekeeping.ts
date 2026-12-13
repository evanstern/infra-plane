// Hypervisor host housekeeping read (spec 110, ADR-0093). Operator session only; mounted under /api.
//
// GET /api/nodes/:node/housekeeping → NodeHousekeepingView: pending updates, disks, firewall and the
//                                     checks derived from them (housekeeping.node).
//
// With `IP_HOUSEKEEPING` unset every route answers 404 and the panel is absent from the node page.
// The refresh of the update list is not here: it is a plan of the action `node.updates.refresh`
// (the plans API). The call is audited once by `audited`.
import { HOUSEKEEPING_NODE_PATTERN } from "@infra-plane/contracts";
import { GateError } from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";

export const housekeepingRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/:node/housekeeping", (c) => {
    const node = c.req.param("node");
    return audited(c, "housekeeping.node", { target: { node } }, async () => {
      const hk = c.get("services").housekeeping;
      if (!hk) throw new GateError("not-found", "No host housekeeping is configured.");
      const view = HOUSEKEEPING_NODE_PATTERN.test(node) ? hk.node(node) : null;
      if (!view) throw new GateError("not-found", `No housekeeping for node ${node}.`);
      return c.json(view);
    });
  });

  return r;
};
