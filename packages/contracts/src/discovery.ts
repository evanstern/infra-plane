// Network discovery and source-of-truth sync on the wire (spec 129, ADR-0120): the plan actions
// `network.scan`, `device.adopt` and `device.ignore`, their target and fingerprint, the device and
// status views the API and `list_discovered_devices` serve, and the schema of IP_DISCOVERY_FILE.
// Nothing here holds a credential: a Pi-hole app password or a NetBox token is named by an
// environment variable and read only by the adapter.
import { z } from "zod";

/** The plan actions of the discovery family; they are the last entries of PLAN_ACTIONS. */
export const DISCOVERY_PLAN_ACTIONS = ["network.scan", "device.adopt", "device.ignore"] as const;
export const isDiscoveryPlanAction = (action: string): boolean =>
  (DISCOVERY_PLAN_ACTIONS as readonly string[]).includes(action);

/** `network.scan` is estate-wide and only an operator approves and applies it. */
export const isNetworkScanPlanAction = (action: string): boolean => action === "network.scan";

export const DEVICE_STATES = ["unknown", "adopted", "ignored"] as const;
export const deviceStateSchema = z.enum(DEVICE_STATES);
export type DeviceState = z.infer<typeof deviceStateSchema>;

/** Discovery adapter kinds an instance of IP_DISCOVERY_FILE may name. */
export const DISCOVERY_KINDS = [
  "pihole-dhcp",
  "hypervisor",
  "runtime",
  "scan-nmap",
  "fake",
] as const;
export const discoveryKindSchema = z.enum(DISCOVERY_KINDS);
export type DiscoveryKind = z.infer<typeof discoveryKindSchema>;

export const SOURCE_OF_TRUTH_KINDS = ["netbox", "fake"] as const;
export const sourceOfTruthKindSchema = z.enum(SOURCE_OF_TRUTH_KINDS);
export type SourceOfTruthKind = z.infer<typeof sourceOfTruthKindSchema>;

export const SCAN_PROBES = ["ping", "tcp-top"] as const;
export const scanProbeSchema = z.enum(SCAN_PROBES);
export type ScanProbe = z.infer<typeof scanProbeSchema>;

/** The largest subnet a scan may cover unless the file raises it: a /22 is 1024 addresses. */
export const SCAN_MAX_PREFIX_DEFAULT = 22;
export const FORGET_DAYS_DEFAULT = 30;
export const SOT_INTERVAL_MINUTES_DEFAULT = 15;

/** A device's key: its MAC as `aa-bb-cc-dd-ee-ff`, or `ip-<address>` when only an address is known. */
export const DEVICE_KEY_PATTERN = /^(?:[0-9a-f]{2}(?:-[0-9a-f]{2}){5}|ip-[0-9a-f:.]{3,45})$/;
export const deviceKeySchema = z.string().regex(DEVICE_KEY_PATTERN, "not a device key");

const CIDR = /^(?:\d{1,3}(?:\.\d{1,3}){3})\/\d{1,2}$/;
export const cidrSchema = z.string().regex(CIDR, "a subnet is an IPv4 CIDR such as 192.0.2.0/24");

// ---- IP_DISCOVERY_FILE ---------------------------------------------------------------------

const instanceName = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9][a-z0-9._-]*$/, "name is lowercase letters, digits, dot, dash or underscore");

/** A secret is named by the environment variable that holds it, never written in the file. */
const envName = z.string().regex(/^[A-Z][A-Z0-9_]*$/, "an environment variable name");

const piholeInstanceSchema = z
  .object({
    name: instanceName,
    kind: z.literal("pihole-dhcp"),
    url: z.url(),
    /** The environment variable holding the Pi-hole app password. */
    passwordEnv: envName,
    caFile: z.string().min(1).optional(),
    insecureTls: z.boolean().optional(),
  })
  .strict();

const hypervisorInstanceSchema = z
  .object({ name: instanceName, kind: z.literal("hypervisor") })
  .strict();
const runtimeInstanceSchema = z.object({ name: instanceName, kind: z.literal("runtime") }).strict();
const fakeInstanceSchema = z.object({ name: instanceName, kind: z.literal("fake") }).strict();

const nmapInstanceSchema = z
  .object({
    name: instanceName,
    kind: z.literal("scan-nmap"),
    /** The nmap binary; default `nmap` on the PATH. */
    binary: z.string().min(1).optional(),
    /** The per-call time limit, seconds. */
    timeoutSec: z.number().int().min(5).max(3600).optional(),
  })
  .strict();

export const discoveryInstanceSchema = z.discriminatedUnion("kind", [
  piholeInstanceSchema,
  hypervisorInstanceSchema,
  runtimeInstanceSchema,
  nmapInstanceSchema,
  fakeInstanceSchema,
]);
export type DiscoveryInstanceConfig = z.infer<typeof discoveryInstanceSchema>;

export const scanSubnetSchema = z
  .object({
    cidr: cidrSchema,
    /** Which probes a run of this subnet sends; default both. */
    probes: z.array(scanProbeSchema).min(1).max(2).optional(),
    /** The scan instance that runs it; default the only scan instance. */
    instance: instanceName.optional(),
  })
  .strict();
export type ScanSubnetConfig = z.infer<typeof scanSubnetSchema>;

export const scanConfigSchema = z
  .object({
    subnets: z.array(scanSubnetSchema).max(50),
    /** Ports a `tcp-top` probe tries. */
    ports: z.array(z.number().int().min(1).max(65535)).min(1).max(200).optional(),
    /** The smallest prefix length (largest subnet) a scan may cover; default 22. */
    maxPrefix: z.number().int().min(8).max(32).optional(),
  })
  .strict();
export type ScanConfig = z.infer<typeof scanConfigSchema>;

const netboxSchema = z
  .object({
    kind: z.literal("netbox"),
    url: z.url(),
    /** The environment variable holding a read-only NetBox API token. */
    tokenEnv: envName,
    caFile: z.string().min(1).optional(),
    insecureTls: z.boolean().optional(),
    intervalMinutes: z.number().int().min(1).max(1440).optional(),
  })
  .strict();
const fakeSotSchema = z
  .object({
    kind: z.literal("fake"),
    intervalMinutes: z.number().int().min(1).max(1440).optional(),
  })
  .strict();
export const sourceOfTruthConfigSchema = z.discriminatedUnion("kind", [
  netboxSchema,
  fakeSotSchema,
]);
export type SourceOfTruthConfig = z.infer<typeof sourceOfTruthConfigSchema>;

/** `IP_DISCOVERY_FILE`: discovery instances, the scan allow list, forget days and the source of truth. */
export const discoveryFileSchema = z
  .object({
    instances: z.array(discoveryInstanceSchema).max(20).default([]),
    scan: scanConfigSchema.optional(),
    forgetDays: z.number().int().min(1).max(3650).optional(),
    sourceOfTruth: sourceOfTruthConfigSchema.optional(),
  })
  .strict()
  .superRefine((file, ctx) => {
    const names = new Set<string>();
    file.instances.forEach((i, n) => {
      if (names.has(i.name)) {
        ctx.addIssue({
          code: "custom",
          path: ["instances", n, "name"],
          message: `duplicate name ${i.name}`,
        });
      }
      names.add(i.name);
    });
    const scanners = file.instances.filter((i) => i.kind === "scan-nmap" || i.kind === "fake");
    file.scan?.subnets.forEach((s, n) => {
      if (s.instance !== undefined && !scanners.some((i) => i.name === s.instance)) {
        ctx.addIssue({
          code: "custom",
          path: ["scan", "subnets", n, "instance"],
          message: `instance ${s.instance} is not a scan instance in this file`,
        });
      }
      if (s.instance === undefined && scanners.length !== 1) {
        ctx.addIssue({
          code: "custom",
          path: ["scan", "subnets", n, "instance"],
          message: "name the scan instance (the file has none or several)",
        });
      }
    });
  });
export type DiscoveryFile = z.infer<typeof discoveryFileSchema>;

// ---- views ---------------------------------------------------------------------------------

export const deviceViewSchema = z.object({
  key: z.string(),
  state: deviceStateSchema,
  mac: z.string().nullable(),
  ip: z.string().nullable(),
  hostname: z.string().nullable(),
  vendor: z.string().nullable(),
  /** The name the source of truth gives it, else the adopted name; null when neither knows one. */
  name: z.string().nullable(),
  /** Open ports a scan saw; null when no scan has seen it. */
  ports: z.array(z.number().int()).nullable(),
  /** Discovery instances that saw it. */
  sources: z.array(z.string()),
  firstSeen: z.string(),
  lastSeen: z.string(),
  /** An ignored device: why, when, and by whom. */
  ignoredReason: z.string().nullable(),
  ignoredAt: z.string().nullable(),
  /** An unknown device that came back after an ignore: what changed. */
  returnedBecause: z.string().nullable(),
  adoptedAt: z.string().nullable(),
  adoptedBy: z.string().nullable(),
  /** The catalog entry an adopted device wrote. */
  catalogName: z.string().nullable(),
});
export type DeviceView = z.infer<typeof deviceViewSchema>;

export const deviceListViewSchema = z.object({
  configured: z.boolean(),
  devices: z.array(deviceViewSchema),
});
export type DeviceListView = z.infer<typeof deviceListViewSchema>;

export const discoveryInstanceStatusSchema = z.object({
  name: z.string(),
  kind: z.string(),
  passive: z.boolean(),
  scan: z.boolean(),
  lastObserveAt: z.string().nullable(),
  /** The error word of the last observe; null after a good one. */
  error: z.string().nullable(),
  sightings: z.number().int(),
});
export type DiscoveryInstanceStatus = z.infer<typeof discoveryInstanceStatusSchema>;

export const scanSubnetViewSchema = z.object({
  cidr: z.string(),
  probes: z.array(scanProbeSchema),
  instance: z.string(),
  lastScanAt: z.string().nullable(),
});
export type ScanSubnetView = z.infer<typeof scanSubnetViewSchema>;

export const sourceOfTruthStatusSchema = z.object({
  name: z.string(),
  kind: z.string(),
  lastImportAt: z.string().nullable(),
  devices: z.number().int(),
  addresses: z.number().int(),
  prefixes: z.number().int(),
  error: z.string().nullable(),
});
export type SourceOfTruthStatus = z.infer<typeof sourceOfTruthStatusSchema>;

export const discoveryStatusViewSchema = z.object({
  configured: z.boolean(),
  instances: z.array(discoveryInstanceStatusSchema),
  subnets: z.array(scanSubnetViewSchema),
  sourceOfTruth: sourceOfTruthStatusSchema.nullable(),
  counts: z.object({
    unknown: z.number().int(),
    adopted: z.number().int(),
    ignored: z.number().int(),
  }),
  forgetDays: z.number().int(),
});
export type DiscoveryStatusView = z.infer<typeof discoveryStatusViewSchema>;

// ---- plans ---------------------------------------------------------------------------------

/** `params` of `network.scan`: a subnet from the allow list and the probes to send. */
export const networkScanParamsSchema = z
  .object({ subnet: cidrSchema, probes: z.array(scanProbeSchema).min(1).max(2).optional() })
  .strict();
export type NetworkScanParams = z.infer<typeof networkScanParamsSchema>;

/** `params` of `device.adopt`: the catalog entry the device becomes. */
export const deviceAdoptParamsSchema = z
  .object({
    key: deviceKeySchema,
    /** The catalog name: `[a-z0-9][a-z0-9-]{0,62}`. */
    name: z
      .string()
      .regex(/^[a-z0-9][a-z0-9-]{0,62}$/, "a catalog name: lowercase letters, digits, dash"),
    purpose: z.string().min(1).max(500),
    /** The host the entry is placed on; default the entry's own name. */
    placementHost: z.string().min(1).max(100).optional(),
  })
  .strict();
export type DeviceAdoptParams = z.infer<typeof deviceAdoptParamsSchema>;

/** `params` of `device.ignore`: the device and an optional reason. */
export const deviceIgnoreParamsSchema = z
  .object({ key: deviceKeySchema, reason: z.string().min(1).max(500).optional() })
  .strict();
export type DeviceIgnoreParams = z.infer<typeof deviceIgnoreParamsSchema>;

/**
 * The plan target of the discovery family. `subject` is `scan` (key: the subnet) or `device` (key: the
 * device key). `name` is what the plan card shows; `vmid` is always null.
 */
export const discoveryPlanTargetSchema = z.object({
  kind: z.literal("discovery"),
  subject: z.enum(["scan", "device"]),
  key: z.string(),
  name: z.string(),
  vmid: z.null(),
});
export type DiscoveryPlanTarget = z.infer<typeof discoveryPlanTargetSchema>;

/**
 * The fingerprint of a discovery plan: a hash of what the plan acts on (a scan's subnet, probes and
 * adapter instance; a device's identity, state and fingerprint) and the per-target counter.
 */
export const discoveryFingerprintSchema = z.object({
  discoveryHash: z.string(),
  subject: z.enum(["scan", "device"]),
  targetCounter: z.number(),
});
export type DiscoveryFingerprint = z.infer<typeof discoveryFingerprintSchema>;
