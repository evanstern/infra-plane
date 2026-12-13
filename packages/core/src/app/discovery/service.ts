// The discovery service (spec 129, ADR-0120): reads the configured discovery instances on one interval,
// joins what they see against everything the estate already accounts for (guest NICs, containers,
// host access, DNS-resolved catalog hosts, adopted devices and the source of truth) and keeps the rest
// as device records: unknown, adopted or ignored. An ignore holds the device's fingerprint; a changed
// fingerprint brings it back. Scans run only through the write gate (`network.scan`); adopt writes
// the catalog through the catalog service. Nothing here holds a credential: adapters do.
import {
  type DeviceAdoptParams,
  type DeviceIgnoreParams,
  type DeviceView,
  type DiscoveryStatusView,
  FORGET_DAYS_DEFAULT,
  type ScanProbe,
  type SourceOfTruthStatus,
} from "@infra-plane/contracts";
import { type Actor, actorKeyOf } from "../../domain/audit.js";
import {
  cidrWithin,
  type DeviceRecord,
  deviceFingerprint,
  deviceKeyOf,
  parseCidr,
  portsChange,
  type ScanRecord,
  sortedPorts,
} from "../../domain/discovery.js";
import { GateError } from "../../domain/plan.js";
import { type DiscoveryPort, normalizeMac, type Sighting } from "../../ports/discovery.js";
import { isPortError } from "../../ports/errors.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import type { CatalogEntryInput } from "../../ports/service-catalog.js";
import type { SotInventory, SourceOfTruthPort } from "../../ports/source-of-truth.js";
import type { CatalogService } from "../catalog.js";

const DAY_MS = 86_400_000;
const PAGE = 200;

/** Something other than discovery that knows addresses: host access, DNS-resolved catalog hosts. */
export interface KnownSource {
  readonly name: string;
  read(
    deadline: Date,
  ): Promise<{ readonly macs: readonly string[]; readonly ips: readonly string[] }>;
}

export interface ScanSubnet {
  readonly cidr: string;
  readonly probes: readonly ScanProbe[];
  readonly instance: string;
}

export interface DiscoveryServiceOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  readonly instances: readonly DiscoveryPort[];
  /** The scan allow list; empty or absent: no scan can be planned. */
  readonly subnets?: readonly ScanSubnet[];
  readonly forgetDays?: number;
  /** Observe interval; the health interval. Default 60 000 ms. */
  readonly intervalMs?: number;
  readonly readTimeoutMs?: number;
  readonly sourceOfTruth?: { readonly port: SourceOfTruthPort; readonly intervalMs: number } | null;
  readonly knownSources?: readonly KnownSource[];
  /** The catalog, reached late; adopt needs it. */
  readonly catalog?: () => Pick<CatalogService, "get" | "put" | "writable"> | undefined;
  readonly setTimer?: (fn: () => void, ms: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
}

export interface DiscoveryService {
  start(): void;
  stop(): void;
  /** Reads every passive instance now (joining a read in flight). Never throws. */
  observeNow(): Promise<void>;
  /** Imports the source of truth now; null when none is configured. Never throws. */
  importNow(): Promise<SourceOfTruthStatus | null>;
  status(): Promise<DiscoveryStatusView>;
  devices(filter?: { readonly state?: DeviceView["state"] }): Promise<DeviceView[]>;
  device(key: string): Promise<DeviceView | null>;
  /** The scan allow list entry covering `subnet` (the same or a larger configured network), or null. */
  scanTarget(subnet: string): { readonly subnet: ScanSubnet; readonly port: DiscoveryPort } | null;
  /** Runs one approved scan and merges what it saw. Throws a GateError when the adapter refuses. */
  runScan(input: {
    readonly planId: string;
    readonly subnet: string;
    readonly probes: readonly ScanProbe[];
    readonly instance: string;
    readonly deadline: Date;
  }): Promise<{ readonly found: number; readonly newDevices: number }>;
  /** Writes the catalog entry and marks the device adopted. Throws a GateError. */
  adopt(actor: Actor, params: DeviceAdoptParams): Promise<DeviceView>;
  ignore(actor: Actor, params: DeviceIgnoreParams): Promise<DeviceView>;
  /** True when the catalog already has an entry of that name; null when it cannot say. */
  catalogNameTaken(name: string): Promise<boolean | null>;
  /** The fingerprint a plan holds for a device: its key, state and what an ignore would compare. */
  deviceHash(key: string): Promise<string | null>;
  /** Stored scans, newest first. */
  scans(limit?: number): Promise<readonly ScanRecord[]>;
}

interface InstanceState {
  lastObserveAt: Date | null;
  error: string | null;
  sightings: number;
}

const errWord = (e: unknown): string => (isPortError(e) ? e.code : "Unreachable");

export const createDiscoveryService = (opts: DiscoveryServiceOptions): DiscoveryService => {
  const { store, clock } = opts;
  const forgetDays = opts.forgetDays ?? FORGET_DAYS_DEFAULT;
  const intervalMs = opts.intervalMs ?? 60_000;
  const readTimeoutMs = opts.readTimeoutMs ?? 15_000;
  const setTimer =
    opts.setTimer ??
    ((fn, ms) => {
      const h = setInterval(fn, ms);
      h.unref();
      return h;
    });
  const clearTimer = opts.clearTimer ?? ((h) => clearInterval(h as NodeJS.Timeout));
  const subnets = opts.subnets ?? [];

  const names = new Set<string>();
  for (const i of opts.instances) {
    if (names.has(i.instance)) throw new Error(`duplicate discovery instance name: ${i.instance}`);
    names.add(i.instance);
  }

  const states = new Map<string, InstanceState>(
    opts.instances.map((i) => [i.instance, { lastObserveAt: null, error: null, sightings: 0 }]),
  );
  /** What the instances flagged `known` saw, by their last read. */
  const knownBySource = new Map<string, { macs: Set<string>; ips: Set<string> }>();
  let sotInventory: SotInventory | null = null;
  let sotStatus: SourceOfTruthStatus | null = opts.sourceOfTruth
    ? {
        name: opts.sourceOfTruth.port.instance,
        kind: opts.sourceOfTruth.port.kind,
        lastImportAt: null,
        devices: 0,
        addresses: 0,
        prefixes: 0,
        error: null,
      }
    : null;
  let timers: unknown[] = [];
  let inflight: Promise<void> | null = null;
  let sotInflight: Promise<SourceOfTruthStatus | null> | null = null;

  const deadline = (): Date => new Date(clock().getTime() + readTimeoutMs);

  // ---- records --------------------------------------------------------------------------------

  const readAll = async (): Promise<DeviceRecord[]> => {
    const out: DeviceRecord[] = [];
    let cursor: string | undefined;
    for (;;) {
      const page = await store.query<DeviceRecord>(
        "discovered-device",
        {},
        cursor === undefined ? { limit: PAGE } : { limit: PAGE, cursor },
      );
      out.push(...page.items);
      if (page.nextCursor === null) break;
      cursor = page.nextCursor;
    }
    return out;
  };

  const getRecord = (key: string): Promise<DeviceRecord | null> =>
    store.get<DeviceRecord>("discovered-device", key);

  const save = async (r: DeviceRecord, prev: DeviceRecord | null): Promise<void> => {
    const next = { ...r, version: (prev?.version ?? 0) + 1 };
    if (prev === null) await store.put("discovered-device", next);
    else await store.compareAndSet("discovered-device", r.id, prev.version, next);
  };

  /** Records have no delete: a device the estate now accounts for, or forgotten, is marked removed. */
  const retire = async (r: DeviceRecord): Promise<void> => {
    await store.compareAndSet("discovered-device", r.id, r.version, {
      ...r,
      removed: true,
      version: r.version + 1,
    });
  };

  // ---- the known join -------------------------------------------------------------------------

  interface Known {
    readonly macs: Set<string>;
    readonly ips: Set<string>;
  }

  const sotNames = (): { byMac: Map<string, string>; byIp: Map<string, string> } => {
    const byMac = new Map<string, string>();
    const byIp = new Map<string, string>();
    for (const d of sotInventory?.devices ?? []) {
      for (const m of d.macs) byMac.set(m, d.name);
      for (const ip of d.ips) byIp.set(ip, d.name);
    }
    return { byMac, byIp };
  };

  const buildKnown = async (records: readonly DeviceRecord[]): Promise<Known> => {
    const macs = new Set<string>();
    const ips = new Set<string>();
    for (const k of knownBySource.values()) {
      for (const m of k.macs) macs.add(m);
      for (const i of k.ips) ips.add(i);
    }
    const sot = sotNames();
    for (const m of sot.byMac.keys()) macs.add(m);
    for (const i of sot.byIp.keys()) ips.add(i);
    for (const r of records) {
      if (r.state !== "adopted") continue;
      if (r.mac) macs.add(r.mac);
      if (r.ip) ips.add(r.ip);
    }
    for (const src of opts.knownSources ?? []) {
      try {
        const k = await src.read(deadline());
        for (const m of k.macs) {
          const n = normalizeMac(m);
          if (n) macs.add(n);
        }
        for (const i of k.ips) ips.add(i);
      } catch {
        // a source that cannot be read adds nothing this pass
      }
    }
    return { macs, ips };
  };

  const isKnown = (s: Sighting, k: Known): boolean =>
    (s.mac !== null && k.macs.has(s.mac)) || (s.ip !== null && k.ips.has(s.ip));

  // ---- merge ----------------------------------------------------------------------------------

  /** Merges one sighting; returns "new" when it created an unknown device. */
  const merge = async (s: Sighting, known: Known): Promise<"new" | "seen" | "known"> => {
    const mac = normalizeMac(s.mac);
    const key = deviceKeyOf(mac, s.ip);
    if (key === null) return "known";
    const prev = await getRecord(key);
    const live = prev !== null && !prev.removed ? prev : null;
    if (isKnown({ ...s, mac }, known)) {
      // A device the estate now accounts for no longer needs a decision.
      if (live !== null && live.state === "unknown") await retire(live);
      return "known";
    }
    const at = s.seenAt.toISOString();
    // An address-only record merges into the MAC's record once the MAC is known.
    let firstSeen = at;
    if (mac !== null && s.ip !== null) {
      const ipOnly = await getRecord(`ip-${s.ip.toLowerCase()}`);
      if (ipOnly !== null && !ipOnly.removed && ipOnly.state === "unknown") {
        firstSeen = ipOnly.firstSeen;
        await retire(ipOnly);
      }
    }
    const ports = s.ports !== undefined ? sortedPorts(s.ports) : (live?.ports ?? null);
    const sources = [...new Set([...(live?.sources ?? []), s.source])].sort();
    const base = {
      id: key,
      createdAt: prev?.createdAt ?? clock(),
      mac,
      ip: s.ip ?? live?.ip ?? null,
      hostname: s.hostname ?? live?.hostname ?? null,
      vendor: s.vendor ?? live?.vendor ?? null,
      sources,
      lastSeen: at,
    };
    if (live === null) {
      const rec: DeviceRecord = {
        ...base,
        version: 0,
        removed: false,
        state: "unknown",
        ports,
        firstSeen,
        fingerprint: deviceFingerprint(key, ports),
        name: null,
        ignoredReason: null,
        ignoredAt: null,
        ignoredBy: null,
        ignoredPorts: null,
        returnedBecause: null,
        adoptedAt: null,
        adoptedBy: null,
        catalogName: null,
      };
      await save(rec, prev);
      return "new";
    }
    let next: DeviceRecord = { ...live, ...base, ports, firstSeen: live.firstSeen };
    if (live.state === "ignored") {
      const now = deviceFingerprint(key, ports);
      if (now !== live.fingerprint) {
        next = {
          ...next,
          state: "unknown",
          fingerprint: now,
          returnedBecause: portsChange(live.ignoredPorts, ports ?? []),
        };
      }
    } else if (live.state === "unknown") {
      next = { ...next, fingerprint: deviceFingerprint(key, ports) };
    }
    await save(next, live);
    return "seen";
  };

  const forget = async (records: readonly DeviceRecord[]): Promise<void> => {
    const cutoff = clock().getTime() - forgetDays * DAY_MS;
    for (const r of records) {
      if (r.state === "unknown" && Date.parse(r.lastSeen) < cutoff) await retire(r);
    }
  };

  // ---- the observe pass -----------------------------------------------------------------------

  const observeAll = async (): Promise<void> => {
    const sightings: Sighting[] = [];
    for (const port of opts.instances) {
      const st = states.get(port.instance) as InstanceState;
      if (!port.capabilities().passive) continue;
      try {
        const seen = await port.observe(deadline());
        st.lastObserveAt = clock();
        st.error = null;
        st.sightings = seen.length;
        if (port.known) {
          const k = { macs: new Set<string>(), ips: new Set<string>() };
          for (const s of seen) {
            if (s.mac) k.macs.add(s.mac);
            if (s.ip) k.ips.add(s.ip);
          }
          knownBySource.set(port.instance, k);
        } else {
          sightings.push(...seen);
        }
      } catch (e) {
        st.error = errWord(e);
      }
    }
    const records = await readAll();
    const known = await buildKnown(records);
    for (const s of sightings) {
      try {
        await merge(s, known);
      } catch {
        // one bad record does not stop the pass
      }
    }
    // A device that became known (a VM got its NIC, the source of truth listed it) needs no item.
    for (const r of records) {
      if (
        r.state === "unknown" &&
        isKnown(
          { mac: r.mac, ip: r.ip, hostname: null, vendor: null, seenAt: clock(), source: "" },
          known,
        )
      ) {
        await retire(r).catch(() => undefined);
      }
    }
    await forget(await readAll());
  };

  const observeNow = (): Promise<void> => {
    inflight ??= observeAll()
      .catch(() => undefined)
      .finally(() => {
        inflight = null;
      });
    return inflight;
  };

  // ---- source of truth ------------------------------------------------------------------------

  const importOnce = async (): Promise<SourceOfTruthStatus | null> => {
    const sot = opts.sourceOfTruth;
    if (!sot || sotStatus === null) return null;
    try {
      const inv = await sot.port.importInventory(deadline());
      sotInventory = inv;
      sotStatus = {
        ...sotStatus,
        lastImportAt: clock().toISOString(),
        devices: inv.devices.length,
        addresses: inv.devices.reduce((n, d) => n + d.ips.length, 0),
        prefixes: inv.prefixes.length,
        error: null,
      };
    } catch (e) {
      sotStatus = { ...sotStatus, error: errWord(e) };
    }
    return sotStatus;
  };

  const importNow = (): Promise<SourceOfTruthStatus | null> => {
    sotInflight ??= importOnce().finally(() => {
      sotInflight = null;
    });
    return sotInflight;
  };

  // ---- views ----------------------------------------------------------------------------------

  const viewOf = (r: DeviceRecord): DeviceView => {
    const sot = sotNames();
    const sotName =
      (r.mac ? sot.byMac.get(r.mac) : undefined) ?? (r.ip ? sot.byIp.get(r.ip) : undefined);
    return {
      key: r.id,
      state: r.state,
      mac: r.mac,
      ip: r.ip,
      hostname: r.hostname,
      vendor: r.vendor,
      name: sotName ?? r.name,
      ports: r.ports === null ? null : [...r.ports],
      sources: [...r.sources],
      firstSeen: r.firstSeen,
      lastSeen: r.lastSeen,
      ignoredReason: r.ignoredReason,
      ignoredAt: r.ignoredAt,
      returnedBecause: r.state === "unknown" ? r.returnedBecause : null,
      adoptedAt: r.adoptedAt,
      adoptedBy: r.adoptedBy,
      catalogName: r.catalogName,
    };
  };

  const live = async (): Promise<DeviceRecord[]> => (await readAll()).filter((r) => !r.removed);

  const scanRecords = async (limit: number): Promise<ScanRecord[]> => {
    const page = await store.query<ScanRecord>("network-scan", {}, { limit });
    return page.items;
  };

  const portOf = (name: string): DiscoveryPort | undefined =>
    opts.instances.find((i) => i.instance === name);

  // ---- the service ----------------------------------------------------------------------------

  return {
    start() {
      if (timers.length > 0) return;
      if (opts.instances.length > 0) {
        void observeNow();
        timers.push(setTimer(() => void observeNow(), intervalMs));
      }
      if (opts.sourceOfTruth) {
        // The source of truth first: its devices keep known hosts out of the unknown list.
        void importNow().then(() => observeNow());
        timers.push(setTimer(() => void importNow(), opts.sourceOfTruth.intervalMs));
      }
    },
    stop() {
      for (const t of timers) clearTimer(t);
      timers = [];
    },
    observeNow,
    importNow,

    async status(): Promise<DiscoveryStatusView> {
      const records = await live();
      const scans = await scanRecords(100);
      return {
        configured: true,
        instances: opts.instances.map((i) => {
          const st = states.get(i.instance) as InstanceState;
          const c = i.capabilities();
          return {
            name: i.instance,
            kind: i.kind,
            passive: c.passive,
            scan: c.scan,
            lastObserveAt: st.lastObserveAt?.toISOString() ?? null,
            error: st.error,
            sightings: st.sightings,
          };
        }),
        subnets: subnets.map((s) => ({
          cidr: s.cidr,
          probes: [...s.probes],
          instance: s.instance,
          lastScanAt: scans.find((x) => x.subnet === s.cidr)?.at ?? null,
        })),
        sourceOfTruth: sotStatus,
        counts: {
          unknown: records.filter((r) => r.state === "unknown").length,
          adopted: records.filter((r) => r.state === "adopted").length,
          ignored: records.filter((r) => r.state === "ignored").length,
        },
        forgetDays,
      };
    },

    async devices(filter) {
      return (await live())
        .filter((r) => filter?.state === undefined || r.state === filter.state)
        .map(viewOf)
        .sort((a, b) =>
          a.lastSeen < b.lastSeen ? 1 : a.lastSeen > b.lastSeen ? -1 : a.key < b.key ? -1 : 1,
        );
    },

    async device(key) {
      const r = await getRecord(key);
      return r !== null && !r.removed ? viewOf(r) : null;
    },

    scanTarget(subnet) {
      const wanted = parseCidr(subnet);
      if (wanted === null) return null;
      const entry = subnets.find((s) => cidrWithin(subnet, s.cidr));
      if (!entry) return null;
      const port = portOf(entry.instance);
      return port ? { subnet: entry, port } : null;
    },

    async runScan(input) {
      const port = portOf(input.instance);
      if (!port) throw new GateError("not-found", `no discovery instance ${input.instance}`);
      let seen: Sighting[];
      try {
        seen = await port.scan(input.subnet, input.probes, input.deadline);
      } catch (e) {
        if (isPortError(e, "Forbidden"))
          throw new GateError("forbidden", "the scan adapter refused that subnet");
        if (isPortError(e, "Unsupported"))
          throw new GateError("unsupported", "the instance cannot scan");
        throw new GateError("unreachable", `the scan did not complete (${errWord(e)})`);
      }
      const records = await readAll();
      const known = await buildKnown(records);
      let newDevices = 0;
      for (const s of seen) {
        if ((await merge(s, known)) === "new") newDevices++;
      }
      const at = clock();
      await store.put("network-scan", {
        id: `scan:${input.planId}`,
        version: 1,
        createdAt: at,
        planId: input.planId,
        subnet: input.subnet,
        instance: input.instance,
        probes: [...input.probes],
        found: seen.length,
        at: at.toISOString(),
      } satisfies ScanRecord);
      return { found: seen.length, newDevices };
    },

    async adopt(actor, params) {
      const rec = await getRecord(params.key);
      if (rec === null || (rec.state as string) === "forgotten") {
        throw new GateError("not-found", "no such device");
      }
      if (rec.state === "adopted")
        throw new GateError("precheck-failed", "that device is already adopted");
      const cat = opts.catalog?.();
      if (!cat) throw new GateError("catalog.read_only", "no service catalog is configured");
      if (!cat.writable())
        throw new GateError("catalog.read_only", "The service catalog cannot be written.");
      const entry: CatalogEntryInput = {
        name: params.name,
        displayName: null,
        purpose: params.purpose,
        placement: { host: params.placementHost ?? params.name },
        docs: [],
        backup: null,
        notes: `Adopted from network discovery: ${rec.mac ?? "no MAC"}, ${rec.ip ?? "no address"}.`,
      };
      await cat.put(actor, entry, null);
      const next: DeviceRecord = {
        ...rec,
        state: "adopted",
        name: params.name,
        catalogName: params.name,
        adoptedAt: clock().toISOString(),
        adoptedBy: actorKeyOf(actor),
        returnedBecause: null,
      };
      await save(next, rec);
      return viewOf(next);
    },

    async ignore(actor, params) {
      const rec = await getRecord(params.key);
      if (rec === null || (rec.state as string) === "forgotten") {
        throw new GateError("not-found", "no such device");
      }
      if (rec.state === "adopted")
        throw new GateError("precheck-failed", "an adopted device cannot be ignored");
      const next: DeviceRecord = {
        ...rec,
        state: "ignored",
        fingerprint: deviceFingerprint(rec.id, rec.ports),
        ignoredPorts: rec.ports,
        ignoredReason: params.reason ?? null,
        ignoredAt: clock().toISOString(),
        ignoredBy: actorKeyOf(actor),
        returnedBecause: null,
      };
      await save(next, rec);
      return viewOf(next);
    },

    async catalogNameTaken(name) {
      const cat = opts.catalog?.();
      if (!cat) return null;
      try {
        return (await cat.get(name)) !== null;
      } catch {
        return null;
      }
    },

    async deviceHash(key) {
      const r = await getRecord(key);
      if (r === null || r.removed) return null;
      return `${r.state}|${deviceFingerprint(r.id, r.ports)}|${r.name ?? ""}`;
    },

    scans: (limit = 50) => scanRecords(limit),
  };
};
