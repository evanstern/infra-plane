// Storage health on the wire (spec 060, ADR-0032): storage instances, shares, client mounts,
// capacity forecasts, the Storage report and the deployment file (`IP_STORAGE_FILE`).
// Vendor-neutral: nothing here names a NAS product.
import { z } from "zod";

export const VOLUME_STATUSES = ["normal", "degraded", "crashed", "unknown"] as const;
export const MOUNT_STATES = ["ok", "stale", "missing", "read-only", "unreachable"] as const;
export const MOUNT_MODES = ["rw", "ro"] as const;
export const SHARE_PROTOCOLS = ["nfs", "smb", "other"] as const;
/** The Capacity state family (spec 060, additions proposal): `full` uses the warn hue. */
export const CAPACITY_STATES = ["ok", "filling", "full", "unknown"] as const;
export const STORAGE_INSTANCE_KINDS = ["synology", "proxmox", "fake"] as const;
export const MOUNT_PROBE_KINDS = ["ssh", "fake"] as const;

export const volumeStatusSchema = z.enum(VOLUME_STATUSES);
export const mountStateSchema = z.enum(MOUNT_STATES);
export const mountModeSchema = z.enum(MOUNT_MODES);
export const shareProtocolSchema = z.enum(SHARE_PROTOCOLS);
export const capacityStateSchema = z.enum(CAPACITY_STATES);
export type VolumeStatus = z.infer<typeof volumeStatusSchema>;
export type MountState = z.infer<typeof mountStateSchema>;
export type MountMode = z.infer<typeof mountModeSchema>;
export type ShareProtocol = z.infer<typeof shareProtocolSchema>;
export type CapacityState = z.infer<typeof capacityStateSchema>;

export const storageCapabilitiesSchema = z.object({
  volumes: z.boolean(),
  shares: z.boolean(),
  quotas: z.boolean(),
});
export type StorageCapabilitiesView = z.infer<typeof storageCapabilitiesSchema>;

/** How an adapter reads the appliance (spec 082 D4): with an administrator or as a plain reader. */
export const STORAGE_ACCESS_MODES = ["admin", "fileStation"] as const;
export const storageAccessModeSchema = z.enum(STORAGE_ACCESS_MODES);
export type StorageAccessMode = z.infer<typeof storageAccessModeSchema>;

export const storageInstanceViewSchema = z.object({
  name: z.string(),
  kind: z.string(),
  capabilities: storageCapabilitiesSchema,
  reachable: z.boolean(),
  lastReadAt: z.string().nullable(),
  /** A port error code (`Unreachable`, `Forbidden`, ...) or null. */
  error: z.string().nullable(),
  /** When the last scan finished, good or not; null before the first one (spec 082 D2). */
  lastScanAt: z.string().nullable(),
  /** When the next scheduled scan starts; null when the poll is not running. */
  nextScanAt: z.string().nullable(),
  /** A scan of this instance is running now. */
  scanning: z.boolean(),
  /** `fileStation` when the read account is no administrator (it lists readable shares only). */
  accessMode: storageAccessModeSchema.nullable(),
  /** The read account's user name (configuration, not a secret), or null when not known. */
  account: z.string().nullable(),
  /** Shares read from the NAS at the last good read. */
  shareCount: z.number().int().nonnegative(),
  /** Declared shares the read account cannot see. */
  hiddenCount: z.number().int().nonnegative(),
});
export type StorageInstanceView = z.infer<typeof storageInstanceViewSchema>;

/** One mount probe for Settings: capability, declared mounts on it and its last read. */
export const mountProbeStatusSchema = z.object({
  name: z.string(),
  kind: z.string(),
  remount: z.boolean(),
  /** Declared mounts that use this probe. */
  mounts: z.number().int().nonnegative(),
  reachable: z.boolean(),
  lastReadAt: z.string().nullable(),
  /** A port error code or null. */
  error: z.string().nullable(),
});
export type MountProbeStatusView = z.infer<typeof mountProbeStatusSchema>;

export const clientMountViewSchema = z.object({
  host: z.string(),
  /** The VM the host is placed on, or null. */
  vm: z.number().int().positive().nullable(),
  mountPoint: z.string(),
  mode: mountModeSchema,
  state: mountStateSchema,
  latencyMs: z.number().nullable(),
  at: z.string(),
});
export type ClientMountView = z.infer<typeof clientMountViewSchema>;

export const shareViewSchema = z.object({
  /** `share:<instance>/<share>`. */
  key: z.string(),
  instance: z.string(),
  name: z.string(),
  volume: z.object({ id: z.string(), name: z.string(), status: volumeStatusSchema }).nullable(),
  protocols: z.array(shareProtocolSchema),
  usedBytes: z.number().nullable(),
  quotaBytes: z.number().nullable(),
  capacity: capacityStateSchema,
  fillDate: z.string().nullable(),
  mounts: z.array(clientMountViewSchema),
  at: z.string(),
});
export type ShareView = z.infer<typeof shareViewSchema>;

// ---- declared shares, visibility and the re-scan (spec 082) ----

/** A share name an operator declares: one path segment, no slash, backslash or control char. */
const plainName = (s: string): boolean =>
  ![...s].some((c) => c === "/" || c === "\\" || c.charCodeAt(0) < 32);
export const shareNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine(plainName, "a share name has no slash or control character");

export const DECLARED_SHARE_SOURCES = ["file", "app"] as const;
export const declaredShareSourceSchema = z.enum(DECLARED_SHARE_SOURCES);
export type DeclaredShareSource = z.infer<typeof declaredShareSourceSchema>;

/** One entry of `shares:` of an instance in the deployment file. */
export const declaredShareFileSchema = z.object({
  name: shareNameSchema,
  note: z.string().max(300).optional(),
});
export type DeclaredShareFile = z.infer<typeof declaredShareFileSchema>;

/** `POST /api/storage/instances/:instance/declared-shares`. `disabled` hides a file entry. */
export const declaredSharePutRequestSchema = z.object({
  name: shareNameSchema,
  note: z.string().max(300).nullable().optional(),
  disabled: z.boolean().optional(),
});
export type DeclaredSharePutRequest = z.infer<typeof declaredSharePutRequestSchema>;

export const SHARE_VISIBILITIES = ["visible", "not-visible"] as const;
export const shareVisibilitySchema = z.enum(SHARE_VISIBILITIES);
export type ShareVisibility = z.infer<typeof shareVisibilitySchema>;

/** Why a declared share is not visible, and what to do about it. */
export const shareReasonSchema = z.object({
  /** `no-read-access`, `not-found`, `not-scanned`. */
  code: z.enum(["no-read-access", "not-found", "not-scanned"]),
  /** One sentence. Names the read account for `no-read-access`. */
  summary: z.string(),
  /** The fix, as steps for the NAS's own admin screens; the adapter words it. */
  fix: z.string(),
});
export type ShareReason = z.infer<typeof shareReasonSchema>;

export const shareEntrySchema = z.object({
  /** `share:<instance>/<name>`. */
  key: z.string(),
  name: z.string(),
  visibility: shareVisibilitySchema,
  /** Declared by an operator (file or app); a discovered share only is `null`. */
  declared: declaredShareSourceSchema.nullable(),
  /** True when a file entry is disabled by an app record (it is then not shown as hidden). */
  disabled: z.boolean(),
  note: z.string().nullable(),
  /** The record version of the app overlay, for edits; null when there is none. */
  version: z.number().int().positive().nullable(),
  /** The share's facts; null when it is not visible. */
  share: z.lazy(() => shareViewSchema).nullable(),
  /** Why it is not visible; null when it is. */
  reason: shareReasonSchema.nullable(),
});
export type ShareEntry = z.infer<typeof shareEntrySchema>;

/** `GET /api/storage/instances/:instance/shares`. */
export const instanceSharesSchema = z.object({
  instance: storageInstanceViewSchema,
  /** Said when the account reads shares only through File Station; null otherwise. */
  note: z.string().nullable(),
  /** The last scan failed; the shares are those of the last good read (spec 082 edge case). */
  stale: z.boolean(),
  entries: z.array(shareEntrySchema),
});
export type InstanceShares = z.infer<typeof instanceSharesSchema>;

/** `DELETE /api/storage/instances/:instance/declared-shares/:name`. */
export const declaredShareRemovedSchema = z.object({
  instance: z.string(),
  name: z.string(),
  removed: z.literal(true),
});
export type DeclaredShareRemoved = z.infer<typeof declaredShareRemovedSchema>;

/** `POST /api/storage/rescan` body: one instance, or every instance when absent. */
export const rescanRequestSchema = z.object({
  instance: z.string().min(1).optional(),
});
export type RescanRequest = z.infer<typeof rescanRequestSchema>;

export const rescanResultSchema = z.object({
  /** When the request was served. */
  scannedAt: z.string(),
  /** The instances scanned, as they read after the scan. */
  instances: z.array(storageInstanceViewSchema),
});
export type RescanResult = z.infer<typeof rescanResultSchema>;

export const forecastSchema = z.object({
  /** A share key, `volume:<instance>/<id>` or `vm:<id>/disk`. */
  subject: z.string(),
  method: z.literal("linear"),
  windowDays: z.number(),
  horizonDays: z.number(),
  samples: z.number().int().nonnegative(),
  spanDays: z.number().nonnegative(),
  slopeBytesPerDay: z.number().nullable(),
  fillDate: z.string().nullable(),
  usedPct: z.number().nullable(),
  state: capacityStateSchema,
});
export type Forecast = z.infer<typeof forecastSchema>;

export const capacityPointSchema = z.object({
  at: z.string(),
  usedBytes: z.number(),
  totalBytes: z.number(),
});
export type CapacityPoint = z.infer<typeof capacityPointSchema>;

/** `GET /api/storage/forecast/:subject`: the forecast and the samples behind the chart. */
export const forecastDetailSchema = forecastSchema.extend({
  points: z.array(capacityPointSchema),
});
export type ForecastDetail = z.infer<typeof forecastDetailSchema>;

/** `GET /api/storage/shares/:instance/:share`. */
export const shareDetailSchema = z.object({
  share: shareViewSchema,
  forecast: forecastDetailSchema,
});
export type ShareDetail = z.infer<typeof shareDetailSchema>;

export const volumeRowSchema = z.object({
  type: z.literal("volume"),
  /** `volume:<instance>/<id>`: a sample subject, not a page. */
  key: z.string(),
  instance: z.string(),
  name: z.string(),
  status: volumeStatusSchema,
  usedBytes: z.number().nullable(),
  totalBytes: z.number().nullable(),
  capacity: capacityStateSchema,
  fillDate: z.string().nullable(),
  at: z.string(),
});
export type VolumeRow = z.infer<typeof volumeRowSchema>;

export const vmDiskRowSchema = z.object({
  type: z.literal("vm-disk"),
  /** `vm:<id>/disk`. */
  key: z.string(),
  vm: z.number().int().positive(),
  name: z.string(),
  usedBytes: z.number().nullable(),
  totalBytes: z.number().nullable(),
  capacity: capacityStateSchema,
  fillDate: z.string().nullable(),
  at: z.string(),
});
export type VmDiskRow = z.infer<typeof vmDiskRowSchema>;

export const storageSubjectSchema = z.discriminatedUnion("type", [
  shareViewSchema.extend({ type: z.literal("share") }),
  volumeRowSchema,
  vmDiskRowSchema,
]);
export type StorageSubject = z.infer<typeof storageSubjectSchema>;

export const storageReportSchema = z.object({
  subjects: z.array(storageSubjectSchema),
  instances: z.array(storageInstanceViewSchema),
  readAt: z.string(),
});
export type StorageReport = z.infer<typeof storageReportSchema>;

/** The params of the `storage.remount` gate action family. */
export const remountParamsSchema = z.object({
  host: z.string().min(1),
  mountPoint: z
    .string()
    .regex(/^\/[A-Za-z0-9._/-]+$/)
    .refine((s) => !s.split("/").includes("..")),
  share: z.string().min(1),
});
export type RemountParams = z.infer<typeof remountParamsSchema>;

/** The plan target of a `storage.remount` plan: one declared client mount. */
export const mountPlanTargetSchema = z.object({
  kind: z.literal("mount"),
  host: z.string(),
  mountPoint: z.string(),
  /** `<instance>/<share>`. */
  share: z.string(),
  /** `<host>:<mountPoint>`, the name the plan goes by. */
  name: z.string(),
  /** The VM the host is placed on, or null. */
  vmid: z.number().nullable(),
});
export type MountPlanTarget = z.infer<typeof mountPlanTargetSchema>;

/** The mount fingerprint: drift on host, mount point, share, source or counter; state is recorded. */
export const mountFingerprintSchema = z.object({
  host: z.string(),
  mountPoint: z.string(),
  share: z.string(),
  source: z.string().nullable(),
  state: mountStateSchema,
  targetCounter: z.number(),
});
export type MountFingerprint = z.infer<typeof mountFingerprintSchema>;

// ---- deployment file (IP_STORAGE_FILE) ----

/** `<digits><unit>` with ms, s, m, h or d. */
export const DURATION_RE = /^[1-9][0-9]*(ms|s|m|h|d)$/;
const durationSchema = z.string().regex(DURATION_RE);

/** An instance or probe name; an instance has no `/` because it is part of `share:<i>/<s>`. */
const instanceNameSchema = z
  .string()
  .min(1)
  .regex(/^[^/\s]+$/);

/** A mount point is checked before any adapter uses it (research R4). */
export const MOUNT_POINT_RE = /^\/[A-Za-z0-9._/-]+$/;
const safeMountPoint = (s: string): boolean => !s.split("/").includes("..");

export const storageInstanceConfigSchema = z.object({
  name: instanceNameSchema,
  kind: z.enum(STORAGE_INSTANCE_KINDS),
  url: z.string().optional(),
  userEnv: z.string().optional(),
  passwordEnv: z.string().optional(),
  /** A PEM file path for a private CA (as the hypervisor adapter does). */
  caFile: z.string().optional(),
  /** Shares the operator expects on this instance, whether or not the read account can see them. */
  shares: z.array(declaredShareFileSchema).default([]),
});
export type StorageInstanceConfig = z.infer<typeof storageInstanceConfigSchema>;

export const mountProbeConfigSchema = z.discriminatedUnion("kind", [
  z.object({
    name: instanceNameSchema,
    kind: z.literal("ssh"),
    user: z.string().min(1),
    keyFileEnv: z.string().min(1),
    knownHostsFile: z.string().min(1),
    every: durationSchema.default("60s"),
    timeout: durationSchema.default("5s"),
  }),
  z.object({
    name: instanceNameSchema,
    kind: z.literal("fake"),
    every: durationSchema.default("60s"),
    timeout: durationSchema.default("5s"),
  }),
]);
export type MountProbeConfig = z.infer<typeof mountProbeConfigSchema>;

export const declaredMountSchema = z.object({
  host: z.string().min(1),
  vm: z.number().int().positive().optional(),
  mountPoint: z.string().regex(MOUNT_POINT_RE).refine(safeMountPoint),
  /** `<instance>/<share>`. */
  share: z.string().regex(/^[^/\s]+\/.+$/),
  mode: mountModeSchema.default("rw"),
  probe: z.string().min(1),
});
export type DeclaredMount = z.infer<typeof declaredMountSchema>;

export const storageConfigFileSchema = z.object({
  sampling: z
    .object({
      every: durationSchema.default("1h"),
      keepDays: z.number().int().positive().default(400),
    })
    .default({ every: "1h", keepDays: 400 }),
  forecast: z
    .object({
      windowDays: z.number().positive().default(30),
      horizonDays: z.number().positive().default(90),
      minDays: z.number().positive().default(7),
      fullPct: z.number().min(0).max(100).default(95),
    })
    .default({ windowDays: 30, horizonDays: 90, minDays: 7, fullPct: 95 }),
  instances: z.array(storageInstanceConfigSchema).default([]),
  probes: z.array(mountProbeConfigSchema).default([]),
  mounts: z.array(declaredMountSchema).default([]),
});
export type StorageConfigFile = z.infer<typeof storageConfigFileSchema>;
