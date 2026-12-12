// Inventory and snapshots on the wire (GET /api/inventory, its SSE events, GET /api/vms/:vmid/snapshots).
import { z } from "zod";
import { vmidSchema, vmStatusSchema } from "./plans.js";

export const NODE_STATUSES = ["online", "offline", "unknown"] as const;
export const nodeStatusSchema = z.enum(NODE_STATUSES);
export type NodeStatus = z.infer<typeof nodeStatusSchema>;

export const inventoryNodeSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: nodeStatusSchema,
});
export type InventoryNode = z.infer<typeof inventoryNodeSchema>;

export const inventoryVmSchema = z.object({
  node: z.string(),
  vmid: z.number(),
  name: z.string(),
  status: vmStatusSchema,
  lock: z.string().nullable(),
  cpu: z.object({ used: z.number(), count: z.number() }),
  memory: z.object({ used: z.number(), max: z.number() }),
  /** `used` is null when the adapter cannot report it. */
  disk: z.object({ used: z.number().nullable(), max: z.number() }),
  uptimeSec: z.number(),
  observedAt: z.string(),
});
export type InventoryVm = z.infer<typeof inventoryVmSchema>;

export const inventorySchema = z.object({
  nodes: z.array(inventoryNodeSchema),
  vms: z.array(inventoryVmSchema),
  confirmedAt: z.string().nullable(),
  stale: z.boolean(),
});
export type Inventory = z.infer<typeof inventorySchema>;

export const snapshotSchema = z.object({
  name: z.string(),
  takenAt: z.string(),
  description: z.string(),
  includesMemory: z.boolean(),
  parent: z.string().nullable(),
  /** The name starts with `ip-safety-`: infra-plane took it before a risky change (spec 050 D4). */
  safety: z.boolean(),
  /** The plan that took a safety snapshot, read from its description; null when none is named. */
  planId: z.string().nullable(),
  /** A safety snapshot past the keep rule: a candidate for the clean-up job (spec 050 D5). */
  pastKeepRule: z.boolean(),
});
export type SnapshotView = z.infer<typeof snapshotSchema>;

export const snapshotListSchema = z.object({
  vm: z.object({ vmid: z.number(), node: z.string(), name: z.string() }),
  snapshots: z.array(snapshotSchema),
});
export type SnapshotListView = z.infer<typeof snapshotListSchema>;

/** The VM a tool reads or lists snapshots of. */
export const vmRefRequestSchema = z.object({ vmid: vmidSchema });
export type VmRefRequest = z.infer<typeof vmRefRequestSchema>;

/** `:vmid` of GET /api/vms/:vmid/snapshots: digits in the path, a positive integer out. */
export const vmidParamSchema = z.object({
  vmid: z
    .string()
    .regex(/^\d+$/, "vmid must be a positive integer")
    .transform(Number)
    .pipe(vmidSchema),
});
