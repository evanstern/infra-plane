// VM resource views (spec 062, FR-005). Operator session only; mounted under /api/vms.
//
// GET /api/vms/:vmid/resources                       → allocation (get_vm_resources)
// GET /api/vms/:vmid/metrics?timeframe=hour|day|week → metric series (get_vm_metrics)
// GET /api/vms/:vmid/hints                           → right-sizing hints (get_rightsizing_hints)
// GET /api/vms/capabilities                          → what the adapter offers
// GET /api/vms/:vmid/transcodes                      → transcodes of media servers on the VM
//
// Each answers `{ supported: true, ...view }` or `{ supported: false, reason }` (a missing
// capability is stated, never an error); an unknown VM is 404. Every read is audited as the
// operation of the same name. Disk growth is a plan: POST /api/plans { action: "vm.disk.grow" }.
import {
  metricsQuerySchema,
  type VmCapabilitiesView,
  vmidParamSchema,
} from "@infra-plane/contracts";
import type { ViewResult } from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { parseInput } from "./input.js";

const flat = <T extends object>(r: ViewResult<T>) =>
  r.supported
    ? { supported: true as const, ...r.value }
    : { supported: false as const, reason: r.reason };

export const vmResourceRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();
  // What the adapter offers; declared before the `/:vmid/...` routes (the page shows only what works).
  r.get("/capabilities", (c) =>
    audited(c, "vms.capabilities", {}, async () => {
      const caps = c.get("services").hypervisor.capabilities();
      return c.json({
        resources: caps.resources === true,
        metrics: caps.metrics === true,
        resizeDisk: caps.resizeDisk === true,
        console: caps.console === true,
        nodeMetrics: caps.nodeMetrics === true,
      } satisfies VmCapabilitiesView);
    }),
  );

  const rawVmid = (raw: string): number => (/^\d+$/.test(raw) ? Number(raw) : Number.NaN);

  r.get("/:vmid/resources", async (c) => {
    const raw = c.req.param("vmid");
    return audited(
      c,
      "get_vm_resources",
      { target: { vmid: rawVmid(raw) }, args: { vmid: raw } },
      async () => {
        const { vmid } = parseInput(vmidParamSchema, c.req.param());
        return c.json(flat(await c.get("services").vmResources.resources(vmid)));
      },
    );
  });

  r.get("/:vmid/metrics", async (c) => {
    const raw = c.req.param("vmid");
    return audited(
      c,
      "get_vm_metrics",
      { target: { vmid: rawVmid(raw) }, args: { vmid: raw, timeframe: c.req.query("timeframe") } },
      async () => {
        const { vmid } = parseInput(vmidParamSchema, c.req.param());
        const q = parseInput(metricsQuerySchema, c.req.query());
        return c.json(flat(await c.get("services").vmResources.metrics(vmid, q.timeframe)));
      },
    );
  });

  r.get("/:vmid/hints", async (c) => {
    const raw = c.req.param("vmid");
    return audited(
      c,
      "get_rightsizing_hints",
      { target: { vmid: rawVmid(raw) }, args: { vmid: raw } },
      async () => {
        const { vmid } = parseInput(vmidParamSchema, c.req.param());
        return c.json(flat(await c.get("services").vmResources.hints(vmid)));
      },
    );
  });

  r.get("/:vmid/transcodes", async (c) => {
    const raw = c.req.param("vmid");
    return audited(
      c,
      "get_vm_transcodes",
      { target: { vmid: rawVmid(raw) }, args: { vmid: raw } },
      async () => {
        const { vmid } = parseInput(vmidParamSchema, c.req.param());
        const { transcodes } = c.get("services");
        if (!transcodes || transcodes.serversOn(vmid).length === 0) {
          return c.json({
            supported: false as const,
            reason: "no media server is placed on this VM",
          });
        }
        return c.json({ supported: true as const, ...(await transcodes.forVm(vmid)) });
      },
    );
  });

  return r;
};
