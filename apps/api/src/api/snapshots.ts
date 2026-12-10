// Snapshot listing (T074). Operator session only; mounted under /api.
//
// GET /api/vms/:vmid/snapshots → 200 SnapshotsJson, newest first   (list_snapshots)
//   unknown vmid → 404 not-found; hypervisor unreachable → 503 unreachable; bad vmid → 400 bad-input.
//
// The VM's node comes from the shared inventory. The MCP tool list_snapshots serves the same body
// through listVmSnapshots.
import { vmidParamSchema } from "@infra-plane/contracts";
import { listVmSnapshots } from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { parseInput } from "./input.js";

export const vmRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/:vmid/snapshots", async (c) => {
    const raw = c.req.param("vmid");
    const vmid = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
    return audited(c, "list_snapshots", { target: { vmid }, args: { vmid: raw } }, async () => {
      const param = parseInput(vmidParamSchema, c.req.param());
      return c.json(await listVmSnapshots(c.get("services"), param.vmid));
    });
  });

  return r;
};
