// VM resource operations (spec 062, ADR-0034): get_vm_resources, get_vm_metrics,
// get_rightsizing_hints (read) and propose_disk_grow (plan only). There is deliberately no console
// operation: a console is an operator's live session, never an agent's tool. propose_disk_grow
// only proposes; approval exists only through the UI (the gate refuses a non-operator anyway).
import {
  metricTimeframeSchema,
  vmDiskGrowParamsSchema,
  vmRefRequestSchema,
} from "@infra-plane/contracts";
import { isGateError } from "../../domain/plan.js";
import { planJson } from "../surface-views.js";
import {
  createVmResourcesService,
  type ViewResult,
  type VmResourcesService,
  VmViewError,
} from "../vm-resources.js";
import { defineOperation } from "./registry.js";
import { OperationRefusal, type OperationServices, refusalOf } from "./types.js";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;

/** The configured service, else one built over the hypervisor port (it holds no state). */
const serviceOf = (services: OperationServices): VmResourcesService =>
  services.vmResources ??
  createVmResourcesService({ hypervisor: services.hypervisor, clock: services.clock });

/** A view result as an operation result: `supported` first, then the value or the reason. */
const flat = <T extends object>(r: ViewResult<T>): Record<string, unknown> =>
  r.supported ? { supported: true, ...r.value } : { supported: false, reason: r.reason };

const refusing = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof VmViewError)
      throw new OperationRefusal(`not-found: ${e.message}`, "not-found", e.message);
    throw e;
  }
};

const readAtOf = (r: Record<string, unknown>): string | null =>
  typeof r.readAt === "string" ? r.readAt : null;

export const getVmResources = defineOperation({
  id: "get_vm_resources",
  description:
    "Reads one VM's allocation from the hypervisor: vCPUs, memory, disks and passed-through " +
    "devices, with the time it was read.",
  input: vmRefRequestSchema,
  effect: "read",
  requires: { port: "hypervisor", feature: "resources" },
  hints: READ_ONLY,
  audit: { target: (a) => ({ vmid: a.vmid }) },
  evidence: { target: (a) => `vm ${a.vmid} resources`, asOf: readAtOf },
  run: async ({ services }, { vmid }) =>
    flat(await refusing(() => serviceOf(services).resources(vmid))),
});

export const getVmMetrics = defineOperation({
  id: "get_vm_metrics",
  description:
    "Reads one VM's metric history (CPU and memory percent, disk and network throughput) for " +
    "the last hour, day or week (default day). Gaps are null.",
  input: vmRefRequestSchema.extend({ timeframe: metricTimeframeSchema.default("day") }),
  effect: "read",
  requires: { port: "hypervisor", feature: "metrics" },
  hints: READ_ONLY,
  audit: { target: (a) => ({ vmid: a.vmid }) },
  evidence: { target: (a) => `vm ${a.vmid} metrics`, asOf: readAtOf },
  run: async ({ services }, { vmid, timeframe }) =>
    flat(await refusing(() => serviceOf(services).metrics(vmid, timeframe))),
});

export const getRightsizingHints = defineOperation({
  id: "get_rightsizing_hints",
  description:
    "Right-sizing hints for one VM from a week of metrics and its allocation: CPU or memory " +
    "over-allocated, memory short, disk nearly full. Each hint carries its evidence and a " +
    "proposed value; nothing changes by reading it.",
  input: vmRefRequestSchema,
  effect: "read",
  requires: [
    { port: "hypervisor", feature: "resources" },
    { port: "hypervisor", feature: "metrics" },
  ],
  hints: READ_ONLY,
  audit: { target: (a) => ({ vmid: a.vmid }) },
  evidence: { target: (a) => `vm ${a.vmid} right-sizing`, asOf: readAtOf },
  run: async ({ services }, { vmid }) =>
    flat(await refusing(() => serviceOf(services).hints(vmid))),
});

export const proposeDiskGrow = defineOperation({
  id: "propose_disk_grow",
  description:
    "Proposes growing one disk of a VM to an absolute size in GiB. Only proposes: nothing " +
    "changes until an operator approves the plan in the UI and apply_change runs it. Refused for " +
    "a shrink or a size above the configured ceiling. The guest filesystem is not resized.",
  input: vmRefRequestSchema.extend(vmDiskGrowParamsSchema.shape),
  effect: "change",
  requires: [
    { port: "hypervisor", feature: "resources" },
    { port: "hypervisor", feature: "resizeDisk" },
  ],
  hints: { readOnly: false, destructive: false, idempotent: false },
  audit: { target: (a) => ({ vmid: a.vmid }) },
  evidence: { target: (a) => `disk grow plan for vm ${a.vmid}` },
  run: async ({ services, actor }, { vmid, disk, newSizeGiB }) => {
    try {
      return planJson(
        await services.gate.planChange(
          { actor, surface: "mcp" },
          { action: "vm.disk.grow", vmid, params: { disk, newSizeGiB } },
        ),
      ) as unknown as Record<string, unknown>;
    } catch (err) {
      if (isGateError(err)) throw refusalOf(err);
      throw err;
    }
  },
});

export const vmResourceOperations = [
  getVmResources,
  getVmMetrics,
  getRightsizingHints,
  proposeDiskGrow,
] as const;
