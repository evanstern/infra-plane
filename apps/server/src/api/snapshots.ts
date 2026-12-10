// Snapshot listing (T074). Operator session only; mounted under /api.
//
// GET /api/vms/:vmid/snapshots → 200 SnapshotsJson, newest first   (list_snapshots)
//   unknown vmid → 404 not-found; hypervisor unreachable → 503 unreachable; bad vmid → 400 bad-input.
//
// The VM's node comes from the shared inventory. The MCP tool list_snapshots serves the same body
// through listVmSnapshots.
import {
  type DeepReadonly,
  type SnapshotListView,
  type SnapshotView,
  vmidParamSchema,
} from "@infra-plane/contracts";
import { GateError, isPortError, type Snapshot } from "@infra-plane/core";
import { Hono } from "hono";
import type { AppEnv, AppServices } from "../env.js";
import { audited } from "./audited.js";
import { parseInput } from "./input.js";
import { currentInventory } from "./inventory.js";

export type SnapshotsJson = DeepReadonly<SnapshotListView>;

const snapshotJson = (s: Snapshot) =>
  ({
    name: s.name,
    takenAt: s.takenAt.toISOString(),
    description: s.description,
    includesMemory: s.includesMemory,
    parent: s.parent,
  }) satisfies DeepReadonly<SnapshotView>;

/** Lists a VM's snapshots, newest first. Throws GateError not-found | unreachable | bad-input. */
export const listVmSnapshots = async (
  services: AppServices,
  vmid: number,
): Promise<SnapshotsJson> => {
  if (!Number.isInteger(vmid) || vmid <= 0) {
    throw new GateError("bad-input", "vmid must be a positive integer");
  }
  const inv = await currentInventory(services);
  const vm = inv.vms.find((v) => v.ref.vmid === vmid);
  if (!vm) {
    // A missing VM in an unconfirmed or stale listing may only mean the hypervisor is down.
    if (inv.stale || inv.confirmedAt === null) {
      throw new GateError("unreachable", "hypervisor unreachable; try again");
    }
    throw new GateError("not-found", `no such VM: ${vmid}`);
  }
  let snapshots: Snapshot[];
  try {
    snapshots = await services.hypervisor.listSnapshots(vm.ref);
  } catch (err) {
    if (isPortError(err, "Unreachable")) {
      throw new GateError("unreachable", "hypervisor unreachable; try again");
    }
    if (isPortError(err, "NotFound")) throw new GateError("not-found", `no such VM: ${vmid}`);
    throw err;
  }
  return {
    vm: { vmid: vm.ref.vmid, node: vm.ref.node, name: vm.name },
    // Reversed first so equal timestamps keep the hypervisor's later-is-newer order.
    snapshots: [...snapshots]
      .reverse()
      .sort((a, b) => b.takenAt.getTime() - a.takenAt.getTime())
      .map(snapshotJson),
  };
};

export const vmRoutes = (): Hono<AppEnv> => {
  const r = new Hono<AppEnv>();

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
