// Storage wiring (spec 060, T013): builds the storage and mount-probe adapters the configuration
// names and the storage service over them. The core sees only the two ports. Unset configuration
// builds nothing and the feature is absent everywhere (the routes answer 404). Credentials are read
// from the environment variable each entry names, once, here; they are never logged or put in an
// error, and a variable that is unset refuses by its name only. The SSH key is a file whose path
// the named variable holds; the key itself is never read here.
import { readFileSync } from "node:fs";
import type { StorageConfigFile } from "@infra-plane/contracts";
import {
  type CapacitySampleRecord,
  createStorageService,
  type MountProbePort,
  type RecordStorePort,
  type StoragePort,
  type StorageProbeConfig,
  type StorageService,
  sampleId,
} from "@infra-plane/core";
import { createProxmoxStorage, createPveClient } from "@infra-plane/hypervisor-proxmox";
import { createDemoMounts, type FakeMountProbe } from "@infra-plane/mount-fake";
import { createSshMountProbe } from "@infra-plane/mount-ssh";
import {
  createDemoStorage,
  demoCapacityHistory,
  type FakeStorage,
} from "@infra-plane/storage-fake";
import { createSynologyStorage } from "@infra-plane/storage-synology";
import type { Config, Env } from "./config.js";

export interface BuiltStorage {
  readonly service: StorageService;
  /** The fake instances and probes among the configured ones, for the demo control ports. */
  readonly fakes: {
    readonly storage: readonly FakeStorage[];
    readonly probes: readonly FakeMountProbe[];
  };
}

export interface StorageWiringOptions {
  readonly clock: () => Date;
  readonly store: RecordStorePort;
  /** The hypervisor's VMs: their disk size is the total of a VM disk sample. */
  readonly vms?: Parameters<typeof createStorageService>[0]["vms"];
  /** The health report's host metrics (the VM disk percent); read late, after health exists. */
  readonly vmMetrics?: Parameters<typeof createStorageService>[0]["vmMetrics"];
  /** Where each credential variable is read from. Default: process.env. */
  readonly env?: Env;
  /** Reads a PEM file. Default: UTF-8 from disk. */
  readonly readFile?: (path: string) => string;
}

const DAY_MS = 86_400_000;
const SEED_STEP_MS = 6 * 3_600_000;

const secretOf = (env: Env, name: string | undefined, what: string): string => {
  const v = name === undefined ? undefined : env[name];
  if (v === undefined || v === "") throw new Error(`storage ${what} variable ${name} is not set`);
  return v;
};

const durationMs = (text: string): number => {
  const m = /^([1-9][0-9]*)(ms|s|m|h|d)$/.exec(text);
  const n = Number(m?.[1] ?? 0);
  const unit = { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: DAY_MS }[
    (m?.[2] ?? "ms") as "ms" | "s" | "m" | "h" | "d"
  ];
  return n * unit;
};

const fileSettings = (
  settings: StorageConfigFile,
  opts: Required<Pick<StorageWiringOptions, "readFile" | "clock">> & {
    env: Env;
    hypervisor: Config["hypervisor"];
  },
): { instances: StoragePort[]; probes: StorageProbeConfig[]; intervalMs: number } => {
  const instances: StoragePort[] = settings.instances.map((i) => {
    if (i.kind === "proxmox") {
      // Spec 108: the pools are read through the hypervisor's own connection and token.
      const pve = opts.hypervisor;
      if (pve.kind !== "proxmox") {
        throw new Error(`storage instance ${i.name}: kind proxmox needs IP_HYPERVISOR=proxmox`);
      }
      return createProxmoxStorage({
        instance: i.name,
        clock: opts.clock,
        client: createPveClient({
          baseUrl: pve.url,
          tokenId: pve.tokenId,
          tokenSecret: pve.tokenSecret,
          insecureTls: pve.insecureTls,
          ...(pve.caFile !== undefined ? { ca: opts.readFile(pve.caFile) } : {}),
        }),
      });
    }
    const ca = i.caFile !== undefined ? opts.readFile(i.caFile) : undefined;
    return createSynologyStorage({
      instance: i.name,
      baseUrl: i.url as string,
      username: secretOf(opts.env, i.userEnv, "credential"),
      password: secretOf(opts.env, i.passwordEnv, "credential"),
      ...(ca !== undefined ? { ca } : {}),
    });
  });
  const probes: StorageProbeConfig[] = settings.probes.map((p) => {
    if (p.kind !== "ssh") throw new Error(`mount probe kind ${p.kind} is not configurable here`);
    const port: MountProbePort = createSshMountProbe({
      name: p.name,
      user: p.user,
      keyFile: secretOf(opts.env, p.keyFileEnv, "key file"),
      knownHostsFile: p.knownHostsFile,
      statTimeoutSec: Math.max(1, Math.round(durationMs(p.timeout) / 1000)),
    });
    return { port, timeoutMs: durationMs(p.timeout) };
  });
  // One poll interval serves the instances and the probes: the shortest probe interval, else 60 s.
  const intervalMs = Math.min(...settings.probes.map((p) => durationMs(p.every)), 60_000);
  return { instances, probes, intervalMs };
};

/** The storage service for the configuration, or null when no storage is configured. */
export const buildStorage = (
  config: Config,
  options: StorageWiringOptions,
): BuiltStorage | null => {
  const sc = config.storage;
  if (sc === null) return null;
  const env = options.env ?? process.env;
  const readFile = options.readFile ?? ((p: string) => readFileSync(p, "utf8"));
  const common = {
    clock: options.clock,
    store: options.store,
    ...(options.vms ? { vms: options.vms } : {}),
    ...(options.vmMetrics ? { vmMetrics: options.vmMetrics } : {}),
  };
  if (sc.source === "fake") {
    // Demo only: two fake instances, three client mounts on the fake VMs, seeded history.
    const demo = createDemoStorage({ clock: options.clock });
    const mounts = createDemoMounts({ clock: options.clock });
    const service = createStorageService({
      ...common,
      instances: demo.instances,
      probes: [{ port: mounts.probe, timeoutMs: 5_000 }],
      mounts: mounts.mounts.map((m) => ({ ...m })),
      declaredShares: demo.declared.map((d) => ({ ...d })),
    });
    return { service, fakes: { storage: demo.instances, probes: [mounts.probe] } };
  }
  const s = sc.settings;
  const built = fileSettings(s, {
    env,
    readFile,
    clock: options.clock,
    hypervisor: config.hypervisor,
  });
  const service = createStorageService({
    ...common,
    instances: built.instances,
    probes: built.probes,
    mounts: s.mounts,
    declaredShares: s.instances.flatMap((i) =>
      i.shares.map((sh) => ({
        instance: i.name,
        name: sh.name,
        ...(sh.note !== undefined ? { note: sh.note } : {}),
      })),
    ),
    forecast: s.forecast,
    intervalMs: built.intervalMs,
    sampleEveryMs: durationMs(s.sampling.every),
  });
  return { service, fakes: { storage: [], probes: [] } };
};

/**
 * Demo only: writes 60 days of capacity samples for the demo shares and volumes, one every six
 * hours, so the forecast has history on first start. A sample's id is its subject and six-hour
 * bucket, so a second call in the same bucket writes nothing new.
 */
export const seedDemoCapacityHistory = async (
  store: RecordStorePort,
  now: Date,
): Promise<number> => {
  let written = 0;
  for (const s of demoCapacityHistory({ now })) {
    const rec: CapacitySampleRecord = {
      id: sampleId(s.subject, s.at, SEED_STEP_MS),
      version: 1,
      createdAt: s.at,
      subject: s.subject,
      usedBytes: s.usedBytes,
      totalBytes: s.totalBytes,
      at: s.at.toISOString(),
    };
    try {
      await store.put("capacity-sample", rec);
      written++;
    } catch {
      // Exists: this bucket is seeded already.
    }
  }
  return written;
};
