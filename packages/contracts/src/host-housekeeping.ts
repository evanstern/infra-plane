// Hypervisor host housekeeping on the wire (ADR-0093, spec 110): pending package updates, physical
// disk health and firewall state of one hypervisor node, and the `node.updates.refresh` plan
// target and fingerprint. No credential and no device serial travels through these types.
import { z } from "zod";

/** The state of one housekeeping check; the health view maps degraded and down to a failing check. */
export const HOUSEKEEPING_CHECK_STATES = ["up", "degraded", "down", "unknown"] as const;
export const housekeepingCheckStateSchema = z.enum(HOUSEKEEPING_CHECK_STATES);
export type HousekeepingCheckState = z.infer<typeof housekeepingCheckStateSchema>;

/** At most this many pending packages are listed by name; the counts are always complete. */
export const MAX_HOUSEKEEPING_UPDATES = 50;

export const housekeepingCheckSchema = z.object({
  /** `housekeeping:<instance>/<node>/updates`, `/disk/<device>` or `/firewall`. */
  id: z.string(),
  name: z.string(),
  state: housekeepingCheckStateSchema,
  /** The reason in one sentence; names the count, the disk or why the read failed. */
  detail: z.string(),
});
export type HousekeepingCheckView = z.infer<typeof housekeepingCheckSchema>;

export const housekeepingUpdateSchema = z.object({
  name: z.string(),
  currentVersion: z.string().nullable(),
  newVersion: z.string(),
  security: z.boolean(),
});
export type HousekeepingUpdateView = z.infer<typeof housekeepingUpdateSchema>;

export const housekeepingDiskSchema = z.object({
  device: z.string(),
  model: z.string().nullable(),
  kind: z.enum(["ssd", "nvme", "hdd", "usb", "unknown"]),
  sizeBytes: z.number().nullable(),
  smart: z.enum(["passed", "failed", "unknown"]),
  /** Percent of rated life used; null when the host does not say. */
  wearoutPct: z.number().nullable(),
  state: housekeepingCheckStateSchema,
});
export type HousekeepingDiskView = z.infer<typeof housekeepingDiskSchema>;

export const nodeHousekeepingSchema = z.object({
  instance: z.string(),
  node: z.string(),
  /** When the last successful read of any part finished; null before the first. */
  readAt: z.string().nullable(),
  updates: z
    .object({
      pending: z.number(),
      security: z.number(),
      /** The first `MAX_HOUSEKEEPING_UPDATES` packages by name. */
      packages: z.array(housekeepingUpdateSchema),
      truncated: z.boolean(),
      /** When the oldest pending security update was first seen; null when none is pending. */
      securitySince: z.string().nullable(),
    })
    .nullable(),
  disks: z.array(housekeepingDiskSchema).nullable(),
  firewall: z.object({ cluster: z.boolean().nullable(), node: z.boolean().nullable() }).nullable(),
  checks: z.array(housekeepingCheckSchema),
  /** Whether the host can refresh its package lists (the plan button shows). */
  canRefresh: z.boolean(),
  /** The thresholds the checks used. */
  wearoutPct: z.number(),
  securityGraceDays: z.number(),
});
export type NodeHousekeepingView = z.infer<typeof nodeHousekeepingSchema>;

export const housekeepingReportSchema = z.object({
  nodes: z.array(nodeHousekeepingSchema),
});
export type HousekeepingReport = z.infer<typeof housekeepingReportSchema>;

/** The target of a `node.updates.refresh` plan: one hypervisor node. `vmid` is always null. */
export const nodePlanTargetSchema = z.object({
  kind: z.literal("node"),
  adapter: z.string(),
  node: z.string(),
  name: z.string(),
  vmid: z.null(),
});
export type NodePlanTarget = z.infer<typeof nodePlanTargetSchema>;

/**
 * The fingerprint of a `node.updates.refresh` plan: a hash of the node's pending-update list and its
 * length. Drift means the list changed between plan and apply.
 */
export const nodeRefreshFingerprintSchema = z.object({
  node: z.string(),
  pendingHash: z.string(),
  pending: z.number(),
  targetCounter: z.number(),
});
export type NodeRefreshFingerprint = z.infer<typeof nodeRefreshFingerprintSchema>;

export const HOUSEKEEPING_PLAN_ACTIONS = ["node.updates.refresh"] as const;
export const isHousekeepingPlanAction = (action: string): boolean =>
  (HOUSEKEEPING_PLAN_ACTIONS as readonly string[]).includes(action);

/** A hypervisor node name as the plan and the routes take it. */
export const HOUSEKEEPING_NODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9-]{0,62}$/;
