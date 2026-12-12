// Storage operations (spec 060, ADR-0022; spec 082): four reads and one change that only proposes.
// storage_rescan re-reads the instances' shares now; it only reads the appliance, so it is a read.
// list_storage, get_share and get_storage_forecast serve the bodies of the storage routes;
// propose_remount plans a `storage.remount` through the gate and never approves it (an approval
// exists only through the UI, and the gate refuses a non-operator actor). They need the storage
// service, so without storage configured they are left out of every tool set (ADR-0022 point 4).
import { z } from "zod";
import { GateError, isGateError } from "../../domain/plan.js";
import { planJson } from "../surface-views.js";
import { defineOperation } from "./registry.js";
import { type OperationServices, refusalOf } from "./types.js";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;
const REQUIRES = { port: "storage", feature: "configured" } as const;

const storageOf = (services: OperationServices) => {
  if (!services.storage) throw new GateError("unsupported", "No storage is configured.");
  return services.storage;
};

const gated = async <T>(fn: () => Promise<T> | T): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (isGateError(err)) throw refusalOf(err);
    throw err;
  }
};

/** `share:<instance>/<share>` or `<instance>/<share>`, as the two parts. */
const splitShare = (share: string): { instance: string; name: string } => {
  const rest = share.startsWith("share:") ? share.slice("share:".length) : share;
  const at = rest.indexOf("/");
  if (at <= 0 || at === rest.length - 1) {
    throw new GateError("storage.bad_share", "a share is <instance>/<share>");
  }
  return { instance: rest.slice(0, at), name: rest.slice(at + 1) };
};

export const listStorage = defineOperation({
  id: "list_storage",
  description:
    "Lists the storage instances (adapter, reachable, last read time, error code), the mount " +
    "probes, and every share with its volume, use, quota, Capacity state (ok, filling, full, " +
    "unknown), fill date and the client mounts that use it with their probed state. `instance` " +
    "keeps only that instance's shares. An unreachable instance keeps its last good read.",
  input: z.object({
    instance: z.string().min(1).optional().describe("Only this storage instance's shares."),
  }),
  effect: "read",
  requires: REQUIRES,
  hints: READ_ONLY,
  audit: { target: (a) => ({ instance: a.instance ?? null }) },
  evidence: { target: (a) => (a.instance ? `storage ${a.instance}` : "storage") },
  run: async ({ services }, { instance }) =>
    gated(async () => {
      const storage = storageOf(services);
      const instances = storage.instances();
      if (instance !== undefined && !instances.some((i) => i.name === instance)) {
        throw new GateError("storage.unknown_instance", `no storage instance named ${instance}`);
      }
      const shares = (await storage.shares()).filter(
        (s) => instance === undefined || s.instance === instance,
      );
      return { instances, probes: storage.probes(), shares };
    }),
});

export const storageRescan = defineOperation({
  id: "storage_rescan",
  description:
    "Re-reads the share list and every share's facts from the storage instance now, instead of " +
    "waiting for the next scheduled scan: use it after something changed on the NAS. `instance` " +
    "scans only that instance; without it every instance is scanned. A scan already running is " +
    "joined. It only reads the appliance. Returns each instance with when it was last scanned, " +
    "when the next scheduled scan starts, its share count and how many declared shares it cannot " +
    "see. An unreachable instance keeps its last good list and says why.",
  input: z.object({
    instance: z.string().min(1).optional().describe("Only this storage instance; default all."),
  }),
  effect: "read",
  requires: REQUIRES,
  hints: READ_ONLY,
  audit: { target: (a) => ({ instance: a.instance ?? null }) },
  evidence: { target: (a) => (a.instance ? `rescan ${a.instance}` : "rescan storage") },
  run: async ({ services }, { instance }) =>
    gated(async () => ({ ...(await storageOf(services).rescan(instance)) })),
});

export const getShare = defineOperation({
  id: "get_share",
  description:
    "Reads one share: its volume, use and quota, Capacity state and fill date, the client mounts " +
    "with their probed state, and its forecast with the samples behind it. `share` is " +
    "<instance>/<share> or the entity key share:<instance>/<share>.",
  input: z.object({
    share: z.string().min(1).describe("The share, <instance>/<share>, from list_storage."),
  }),
  effect: "read",
  requires: REQUIRES,
  hints: READ_ONLY,
  audit: { target: (a) => ({ share: a.share }) },
  evidence: {
    target: (a) => `share ${a.share}`,
    asOf: (r) => {
      const share = r.share as { at?: unknown } | undefined;
      return typeof share?.at === "string" ? share.at : null;
    },
  },
  run: async ({ services }, { share }) =>
    gated(async () => {
      const { instance, name } = splitShare(share);
      return { ...(await storageOf(services).share(instance, name)) };
    }),
});

export const getStorageForecast = defineOperation({
  id: "get_storage_forecast",
  description:
    "Reads the capacity forecast of one subject: a share (share:<instance>/<share>), a volume " +
    "(volume:<instance>/<id>) or a VM disk (vm:<vmid>/disk). It is the least-squares line of used " +
    "bytes over the window: samples, span, slope per day, the date it reaches the total, percent " +
    "used and the Capacity state; with the samples behind it.",
  input: z.object({
    subject: z
      .string()
      .min(1)
      .describe("share:<instance>/<share>, volume:<instance>/<id> or vm:<vmid>/disk."),
  }),
  effect: "read",
  requires: REQUIRES,
  hints: READ_ONLY,
  audit: { target: (a) => ({ subject: a.subject }) },
  evidence: { target: (a) => `forecast ${a.subject}` },
  run: async ({ services }, { subject }) =>
    gated(async () => ({ ...(await storageOf(services).forecast(subject)) })),
});

export const proposeRemount = defineOperation({
  id: "propose_remount",
  description:
    "Plans a remount of one declared client mount (host and mount point, as list_storage shows " +
    "them). Nothing changes until an operator approves the plan in the UI and apply_change runs " +
    "it; the apply unmounts the mount lazily, mounts it again and probes it. Refused when the " +
    "mount is not declared or its probe cannot remount.",
  input: z.object({
    host: z.string().min(1).describe("The client host, as declared."),
    mountPoint: z.string().min(1).describe("The mount point on that host, for example /mnt/media."),
  }),
  effect: "change",
  requires: { port: "storage", feature: "remount" },
  hints: { readOnly: false, destructive: false, idempotent: false },
  audit: {
    target: (a) => ({ host: a.host, mountPoint: a.mountPoint }),
    // The plan's own target (share included), as plan_change does for a workload plan.
    resultTarget: (r) => {
      const t = r.target;
      return t !== null && typeof t === "object" && (t as { kind?: unknown }).kind === "mount"
        ? { ...(t as Record<string, unknown>) }
        : null;
    },
    planId: () => null,
  },
  evidence: { target: (a) => `remount ${a.mountPoint} on ${a.host}` },
  run: async ({ services, actor }, { host, mountPoint }) =>
    gated(async () => {
      const declared = storageOf(services).remountTarget(host, mountPoint);
      if (!declared) {
        throw new GateError("not-found", `no declared mount ${mountPoint} on ${host}`);
      }
      const plan = await services.gate.planChange(
        { actor, surface: "mcp" },
        {
          action: "storage.remount",
          params: { host, mountPoint, share: declared.mount.share },
        },
      );
      return planJson(plan) as unknown as Record<string, unknown>;
    }),
});
