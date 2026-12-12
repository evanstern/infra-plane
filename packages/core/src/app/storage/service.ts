// The storage service (spec 060, FR-004): reads the configured storage instances and mount probes
// on one interval, keeps the last good read of each (an unreachable instance keeps what it last
// said and is named unreachable), records capacity samples on its own interval, and serves the
// views the API, the operations, the Inbox and the Q&A source read. It is also the `storage` check
// source the health service joins (research R6). Nothing about the NAS is stored beyond the
// `capacity-sample` records (ADR-0007): every view is computed from the last reads.
import {
  type ClientMountView,
  type DeclaredMount,
  type DeclaredShareFile,
  type DeclaredSharePutRequest,
  type DeclaredShareSource,
  type Forecast,
  type ForecastDetail,
  type InstanceShares,
  type RescanResult,
  type ShareDetail,
  type ShareEntry,
  type ShareReason,
  type ShareView,
  type StorageInstanceView,
  type StorageReport,
  type StorageSubject,
  shareNameSchema,
  type VmDiskRow,
  type VolumeRow,
} from "@infra-plane/contracts";
import { type Actor, actorKeyOf } from "../../domain/audit.js";
import { GateError } from "../../domain/plan.js";
import type { CheckResult, CheckSourcePort, SourceCheck } from "../../ports/check-source.js";
import { isPortError } from "../../ports/errors.js";
import type { MountProbePort, ProbedMount } from "../../ports/mount-probe.js";
import type { RecordStorePort, StoredRecord } from "../../ports/record-store.js";
import type { StoragePort, StorageShare, StorageVolume } from "../../ports/storage.js";
import {
  DEFAULT_FORECAST,
  type ForecastOptions,
  forecastOf,
  type SamplePoint,
} from "./forecast.js";
import {
  capacityHistory,
  createSamplingLoop,
  type SamplingLoop,
  type SubjectReading,
  vmDiskReadings,
} from "./samples.js";

export const STORAGE_SOURCE_NAME = "storage";

const DAY_MS = 86_400_000;
/** Newest results kept per check (the same cap the check-source port promises). */
const MAX_RESULTS = 50;

/** A share the deployment file declares for an instance (spec 082 D3). */
export interface DeclaredShareFileEntry extends DeclaredShareFile {
  readonly instance: string;
}

/** The stored form of an app declaration. `removed` marks a remove (the store cannot delete). */
export interface StorageShareRecord extends StoredRecord {
  readonly instance: string;
  readonly name: string;
  readonly note: string | null;
  readonly disabled: boolean;
  readonly removed: boolean;
  readonly updatedAt: string;
  readonly updatedBy: string;
}

export interface StorageProbeConfig {
  readonly port: MountProbePort;
  /** Time one mount's stat may take; a host's deadline is this times the mounts on it plus one. */
  readonly timeoutMs?: number;
}

export interface StorageServiceOptions {
  readonly clock: () => Date;
  /** Where `capacity-sample` records live. */
  readonly store: RecordStorePort;
  readonly instances: readonly StoragePort[];
  readonly probes?: readonly StorageProbeConfig[];
  /** The declared client mounts (deployment file). */
  readonly mounts?: readonly DeclaredMount[];
  /** The declared shares of the deployment file: the baseline of the `storage-share` records. */
  readonly declaredShares?: readonly DeclaredShareFileEntry[];
  readonly forecast?: Partial<ForecastOptions>;
  /** The VMs of the hypervisor: their configured disk size is the total of a VM disk sample. */
  readonly vms?: {
    snapshot(): {
      readonly vms: readonly {
        readonly ref: { readonly vmid: number };
        readonly name: string;
        readonly disk: { readonly max: number };
      }[];
    };
  };
  /** Host metrics placed on entities (the health report's `metrics`): the VM disk percent. */
  readonly vmMetrics?: () => readonly {
    readonly entity: string | null;
    readonly diskPct: number | null;
  }[];
  /** Poll interval of instances and probes. Default 60 000 ms. */
  readonly intervalMs?: number;
  /** Time one instance read may take. Default 10 000 ms. */
  readonly readTimeoutMs?: number;
  /** Sampling interval. Default one hour. */
  readonly sampleEveryMs?: number;
  readonly setTimer?: (fn: () => void, ms: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
}

/** The status of one mount probe, for Settings. */
export interface MountProbeStatus {
  readonly name: string;
  readonly kind: string;
  readonly remount: boolean;
  /** Declared mounts that use this probe. */
  readonly mounts: number;
  readonly reachable: boolean;
  readonly lastReadAt: string | null;
  /** A port error code or null. */
  readonly error: string | null;
}

/** What the gate needs to remount one declared mount. */
export interface RemountTarget {
  readonly mount: DeclaredMount;
  readonly probe: MountProbePort;
  readonly timeoutMs: number;
}

export interface StorageService {
  /** Starts the poll and sampling loops (and an immediate first poll). Idempotent. */
  start(): void;
  stop(): void;
  /** Reads every instance and probe now (joining a read in flight). */
  refreshNow(): Promise<void>;
  /**
   * Re-scans one instance, or every instance when `instance` is absent: forgets what the adapter
   * cached, then reads the share list and every share's facts now. A scan already running for an
   * instance is joined, not repeated (spec 082 D2). Throws GateError storage.unknown_instance.
   */
  rescan(instance?: string): Promise<RescanResult>;
  /** One instance's shares: discovered and declared, merged by name, with visibility and reasons. */
  instanceShares(instance: string): Promise<InstanceShares>;
  /** Operator only. Declares a share (or changes its note or disabled flag) for an instance. */
  declareShare(
    actor: Actor,
    instance: string,
    request: DeclaredSharePutRequest,
  ): Promise<ShareEntry>;
  /**
   * Operator only. Removes an app declaration. A declaration from the file is refused with
   * `storage.share_from_file` (disable it instead, ADR-0043).
   */
  removeDeclaredShare(actor: Actor, instance: string, name: string): Promise<void>;
  /** Writes the capacity samples of this interval that are not written yet; the count. */
  sampleNow(): Promise<number>;
  instances(): StorageInstanceView[];
  probes(): MountProbeStatus[];
  shares(): Promise<ShareView[]>;
  /** Throws GateError storage.bad_share, storage.unknown_instance or storage.unknown_share. */
  share(instance: string, name: string): Promise<ShareDetail>;
  /** The subject is a share key, `volume:<instance>/<id>` or `vm:<id>/disk`. Same refusals. */
  forecast(subject: string): Promise<ForecastDetail>;
  report(): Promise<StorageReport>;
  /** The check source the health service joins. */
  checkSource(): CheckSourcePort;
  /** The declared mount on `host` at `mountPoint` with its probe; null when none is declared. */
  remountTarget(host: string, mountPoint: string): RemountTarget | null;
  /** Probes one declared mount now and keeps the result; null when none is declared. */
  reprobe(host: string, mountPoint: string): Promise<ProbedMount | null>;
}

interface InstanceState {
  readonly port: StoragePort;
  volumes: StorageVolume[] | null;
  shares: StorageShare[] | null;
  reachable: boolean;
  readAt: Date | null;
  error: string | null;
  /** When the last scan finished, good or not. */
  scanAt: Date | null;
  /** The scan running now; later callers join it. */
  scanning: Promise<void> | null;
}

interface MountEntry {
  readonly declared: DeclaredMount;
  probed: ProbedMount | null;
}

interface ProbeEntry {
  readonly cfg: StorageProbeConfig;
  readAt: Date | null;
  error: string | null;
}

const errCode = (e: unknown): string => (isPortError(e) ? e.code : "Unreachable");

const mountKey = (host: string, mountPoint: string): string => `${host}\u0000${mountPoint}`;

const declaredKey = (instance: string, name: string): string => `${instance}\u0000${name}`;

export const shareKeyOf = (instance: string, name: string): string => `share:${instance}/${name}`;

const parseSlash = (rest: string): { head: string; tail: string } | null => {
  const at = rest.indexOf("/");
  if (at <= 0 || at === rest.length - 1) return null;
  return { head: rest.slice(0, at), tail: rest.slice(at + 1) };
};

const mountText = (state: ProbedMount["state"], mountPoint: string): string =>
  state === "stale"
    ? `stale: mount ${mountPoint} does not answer`
    : state === "missing"
      ? `missing: mount ${mountPoint} is not mounted`
      : `read-only: mount ${mountPoint} is mounted read-only but declared read-write`;

export const createStorageService = (opts: StorageServiceOptions): StorageService => {
  const clock = opts.clock;
  const intervalMs = opts.intervalMs ?? 60_000;
  const readTimeoutMs = opts.readTimeoutMs ?? 10_000;
  const forecastOptions: ForecastOptions = { ...DEFAULT_FORECAST, ...(opts.forecast ?? {}) };
  const setTimer =
    opts.setTimer ??
    ((fn, ms) => {
      const handle = setTimeout(fn, ms);
      handle.unref();
      return handle;
    });
  const clearTimer = opts.clearTimer ?? ((h) => clearTimeout(h as NodeJS.Timeout));

  const instanceStates = new Map<string, InstanceState>();
  for (const port of opts.instances) {
    if (instanceStates.has(port.instance)) {
      throw new Error(`duplicate storage instance name: ${port.instance}`);
    }
    instanceStates.set(port.instance, {
      port,
      volumes: null,
      shares: null,
      reachable: false,
      readAt: null,
      error: null,
      scanAt: null,
      scanning: null,
    });
  }
  const probeEntries = new Map<string, ProbeEntry>();
  for (const cfg of opts.probes ?? []) {
    if (probeEntries.has(cfg.port.name)) {
      throw new Error(`duplicate mount probe name: ${cfg.port.name}`);
    }
    probeEntries.set(cfg.port.name, { cfg, readAt: null, error: null });
  }
  const mountEntries = new Map<string, MountEntry>();
  for (const declared of opts.mounts ?? []) {
    if (!probeEntries.has(declared.probe)) {
      throw new Error(
        `mount ${declared.host}:${declared.mountPoint} names an unknown probe: ${declared.probe}`,
      );
    }
    mountEntries.set(mountKey(declared.host, declared.mountPoint), { declared, probed: null });
  }

  /** Check results by served-check id, newest first. */
  const results = new Map<string, CheckResult[]>();
  const record = (id: string, r: CheckResult): void => {
    const list = results.get(id) ?? [];
    list.unshift(r);
    if (list.length > MAX_RESULTS) list.length = MAX_RESULTS;
    results.set(id, list);
  };
  const mountCheckId = (m: DeclaredMount): string => `mount:${m.host}:${m.mountPoint}`;
  const volumeCheckId = (instance: string, volumeId: string): string =>
    `volume:${instance}/${volumeId}`;

  const recordMount = (entry: MountEntry, p: ProbedMount): void => {
    entry.probed = p;
    // A host that does not answer is no result at all, so the check goes silent in time.
    if (p.state === "unreachable") return;
    record(mountCheckId(entry.declared), {
      at: p.at,
      success: p.state === "ok",
      durationMs: p.latencyMs,
      failedConditions: [],
      error: p.state === "ok" ? null : mountText(p.state, p.mountPoint),
    });
  };

  // ---- declared shares (spec 082 D3) --------------------------------------------------------

  const fileDeclared = new Map<string, DeclaredShareFileEntry>();
  for (const d of opts.declaredShares ?? []) {
    if (!instanceStates.has(d.instance)) {
      throw new Error(`declared share ${d.name} names an unknown instance: ${d.instance}`);
    }
    fileDeclared.set(declaredKey(d.instance, d.name), d);
  }
  /** The app's records, kept in memory so the sync views (`instances()`) can count them. */
  let appRecords = new Map<string, StorageShareRecord>();

  const loadAppRecords = async (): Promise<void> => {
    try {
      const next = new Map<string, StorageShareRecord>();
      let cursor: string | undefined;
      for (let i = 0; i < 50; i++) {
        const res = await opts.store.query<StorageShareRecord>(
          "storage-share",
          {},
          { limit: 100, ...(cursor ? { cursor } : {}) },
        );
        for (const r of res.items) next.set(declaredKey(r.instance, r.name), r);
        if (!res.nextCursor) break;
        cursor = res.nextCursor;
      }
      appRecords = next;
    } catch {
      // The last read of the records stays; a store that is down is not a storage fault.
    }
  };

  interface Declared {
    readonly name: string;
    readonly source: DeclaredShareSource;
    readonly note: string | null;
    readonly disabled: boolean;
    readonly version: number | null;
  }

  /** The declared shares of an instance: the file's, overlaid by the app's records, by name. */
  const declaredFor = (instance: string): Declared[] => {
    const out = new Map<string, Declared>();
    for (const d of fileDeclared.values()) {
      if (d.instance !== instance) continue;
      const rec = appRecords.get(declaredKey(instance, d.name));
      const live = rec && !rec.removed ? rec : undefined;
      out.set(d.name, {
        name: d.name,
        source: "file",
        note: live ? (live.note ?? d.note ?? null) : (d.note ?? null),
        disabled: live?.disabled ?? false,
        version: live?.version ?? null,
      });
    }
    for (const rec of appRecords.values()) {
      if (rec.instance !== instance || rec.removed || out.has(rec.name)) continue;
      out.set(rec.name, {
        name: rec.name,
        source: "app",
        note: rec.note,
        disabled: rec.disabled,
        version: rec.version,
      });
    }
    return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
  };

  const GENERIC_FIX =
    "Give the read account read access to the shared folder in the appliance's admin screens, " +
    "then press Re-scan. infra-plane never changes permissions.";

  /** Why a declared share is not in the list the appliance gave (spec 082 D4). */
  const reasonFor = (s: InstanceState, name: string): ShareReason => {
    if (s.shares === null) {
      return {
        code: "not-scanned",
        summary: `${s.port.instance} has not been read yet${s.error ? ` (${s.error})` : ""}, so ${name} cannot be checked.`,
        fix: "Wait for the first scan or press Re-scan. If the instance stays unreachable, fix that first.",
      };
    }
    const account = s.port.account?.() ?? null;
    const who = account === null ? "the read account" : `the read account ${account}`;
    if (s.port.accessMode?.() === "admin") {
      return {
        code: "not-found",
        summary: `${s.port.instance} lists no shared folder named ${name}; ${who} sees every shared folder.`,
        fix: "Check the name against the shared folder names on the appliance (a typo or a rename), or remove this declaration.",
      };
    }
    return {
      code: "no-read-access",
      summary: `${who} lacks read access to ${name}, or no shared folder has that name; an account that is no administrator lists only the folders it can read.`,
      fix: s.port.permissionFix?.(name) ?? GENERIC_FIX,
    };
  };

  /** The entry list of one instance: discovered shares and declared ones, merged by name. */
  const entriesOf = async (s: InstanceState): Promise<ShareEntry[]> => {
    const instance = s.port.instance;
    const declared = new Map(declaredFor(instance).map((d) => [d.name, d]));
    const entries: ShareEntry[] = [];
    for (const sh of s.shares ?? []) {
      const d = declared.get(sh.name);
      declared.delete(sh.name);
      entries.push({
        key: shareKeyOf(instance, sh.name),
        name: sh.name,
        visibility: "visible",
        declared: d?.source ?? null,
        disabled: d?.disabled ?? false,
        note: d?.note ?? null,
        version: d?.version ?? null,
        share: await shareView(s, sh),
        reason: null,
      });
    }
    for (const d of declared.values()) {
      entries.push({
        key: shareKeyOf(instance, d.name),
        name: d.name,
        visibility: "not-visible",
        declared: d.source,
        disabled: d.disabled,
        note: d.note,
        version: d.version,
        share: null,
        reason: d.disabled ? null : reasonFor(s, d.name),
      });
    }
    return entries.sort((a, b) => a.name.localeCompare(b.name));
  };

  const operatorOnly = (actor: Actor): void => {
    if (actor.kind !== "operator") {
      throw new GateError("not-operator", "only an operator can change declared shares");
    }
  };

  const recordId = (instance: string, name: string): string => `storage-share:${instance}/${name}`;

  /** Writes one record with compare-and-set; a lost race reads again and tries once more. */
  const writeRecord = async (
    actor: Actor,
    instance: string,
    name: string,
    change: (
      prev: StorageShareRecord | undefined,
    ) => Pick<StorageShareRecord, "note" | "disabled" | "removed">,
  ): Promise<void> => {
    const id = recordId(instance, name);
    for (let attempt = 0; attempt < 3; attempt++) {
      const prev = await opts.store.get<StorageShareRecord>("storage-share", id);
      const now = clock();
      const next: StorageShareRecord = {
        id,
        version: prev ? prev.version + 1 : 1,
        createdAt: prev?.createdAt ?? now,
        instance,
        name,
        ...change(prev ?? undefined),
        updatedAt: now.toISOString(),
        updatedBy: actorKeyOf(actor),
      };
      try {
        if (prev) await opts.store.compareAndSet("storage-share", id, prev.version, next);
        else await opts.store.put("storage-share", next);
        await loadAppRecords();
        return;
      } catch (e) {
        if (!(isPortError(e, "Exists") || isPortError(e, "VersionConflict"))) throw e;
      }
    }
    throw new GateError("storage.share_from_file", "The declared share changed; try again.");
  };

  // ---- polling ------------------------------------------------------------------------------

  const pollInstance = async (s: InstanceState): Promise<void> => {
    try {
      const deadline = new Date(clock().getTime() + readTimeoutMs);
      const caps = s.port.capabilities();
      const volumes = caps.volumes ? await s.port.listVolumes(deadline) : [];
      const shares = caps.shares ? await s.port.listShares(deadline) : [];
      s.volumes = volumes;
      s.shares = shares;
      s.reachable = true;
      s.readAt = clock();
      s.error = null;
      for (const v of volumes) {
        if (v.status === "unknown") continue;
        record(volumeCheckId(s.port.instance, v.id), {
          at: v.at,
          success: v.status === "normal",
          durationMs: null,
          failedConditions: [],
          error: v.status === "normal" ? null : `volume ${v.name} is ${v.status}`,
        });
      }
    } catch (e) {
      // The last good data stays; only the reachability and the reason change.
      s.reachable = false;
      s.error = errCode(e);
    } finally {
      s.scanAt = clock();
    }
  };

  /**
   * One scan of one instance. A scan already running is joined (spec 082 D2). `fresh` makes the
   * adapter forget its cached session first, so a permission granted on the appliance since the
   * last login is seen now (spec 082 D1); the poll does not do this on every tick.
   */
  const scanInstance = (s: InstanceState, fresh: boolean): Promise<void> => {
    s.scanning ??= (async () => {
      if (fresh) {
        try {
          await s.port.refresh?.();
        } catch {
          // A session that will not log out is dropped by the appliance; the read below decides.
        }
      }
      await Promise.all([pollInstance(s), loadAppRecords()]);
    })().finally(() => {
      forecasts.clear();
      s.scanning = null;
    });
    return s.scanning;
  };
  /** Probes the mounts of one host through one probe; a throw keeps each mount's last result. */
  const pollHost = async (
    probe: ProbeEntry,
    host: string,
    entries: readonly MountEntry[],
  ): Promise<string | null> => {
    const timeoutMs = probe.cfg.timeoutMs ?? 5_000;
    try {
      const deadline = new Date(clock().getTime() + timeoutMs * (entries.length + 1));
      const out = await probe.cfg.port.probe(
        host,
        entries.map((e) => ({ mountPoint: e.declared.mountPoint, mode: e.declared.mode })),
        deadline,
      );
      for (const p of out) {
        const entry = entries.find((e) => e.declared.mountPoint === p.mountPoint);
        if (entry) recordMount(entry, p);
      }
      return null;
    } catch (e) {
      return errCode(e);
    }
  };

  const pollProbe = async (probe: ProbeEntry): Promise<void> => {
    const byHost = new Map<string, MountEntry[]>();
    for (const m of mountEntries.values()) {
      if (m.declared.probe !== probe.cfg.port.name) continue;
      byHost.set(m.declared.host, [...(byHost.get(m.declared.host) ?? []), m]);
    }
    const codes = await Promise.all(
      [...byHost].map(([host, entries]) => pollHost(probe, host, entries)),
    );
    const failed = codes.find((c) => c !== null) ?? null;
    probe.error = failed;
    if (failed === null) probe.readAt = clock();
  };

  let running = false;
  let timer: unknown = null;
  /** When the timer fires: the next scheduled scan. */
  let nextAt: Date | null = null;
  let inflight: Promise<void> | null = null;
  const forecasts = new Map<string, ForecastDetail>();

  const schedule = (): void => {
    if (timer !== null) clearTimer(timer);
    timer = null;
    nextAt = null;
    if (!running) return;
    nextAt = new Date(clock().getTime() + intervalMs);
    timer = setTimer(() => {
      timer = null;
      nextAt = null;
      void refreshNow();
    }, intervalMs);
  };

  const refreshNow = (): Promise<void> => {
    inflight ??= Promise.all([
      ...[...instanceStates.values()].map((s) => scanInstance(s, false)),
      ...[...probeEntries.values()].map(pollProbe),
    ])
      .then(() => undefined)
      .finally(() => {
        forecasts.clear();
        inflight = null;
        schedule();
      });
    return inflight;
  };

  const rescan = async (instance?: string): Promise<RescanResult> => {
    const targets =
      instance === undefined ? [...instanceStates.values()] : [instanceOrRefuse(instance)];
    await Promise.all(targets.map((s) => scanInstance(s, true)));
    return { scannedAt: clock().toISOString(), instances: targets.map(instanceView) };
  };

  // ---- readings and forecasts ---------------------------------------------------------------

  const volumeOf = (s: InstanceState, id: string | null): StorageVolume | null =>
    id === null ? null : (s.volumes?.find((v) => v.id === id) ?? null);

  /** A share's size for the forecast: its quota, else the volume it lives on. */
  const shareTotal = (s: InstanceState, share: StorageShare): number | null =>
    share.quotaBytes ?? volumeOf(s, share.volumeId)?.totalBytes ?? null;

  const vmDisks = (): SubjectReading[] =>
    opts.vms ? vmDiskReadings(opts.vms.snapshot().vms, opts.vmMetrics?.() ?? []) : [];

  /** The current reading of every subject; `onlyReachable` leaves out instances not read now. */
  const readings = (onlyReachable: boolean): SubjectReading[] => {
    const out: SubjectReading[] = [];
    for (const s of instanceStates.values()) {
      if (onlyReachable && !s.reachable) continue;
      for (const sh of s.shares ?? []) {
        out.push({
          subject: shareKeyOf(s.port.instance, sh.name),
          usedBytes: sh.usedBytes,
          totalBytes: shareTotal(s, sh),
        });
      }
    }
    for (const s of instanceStates.values()) {
      if (onlyReachable && !s.reachable) continue;
      for (const v of s.volumes ?? []) {
        out.push({
          subject: `volume:${s.port.instance}/${v.id}`,
          usedBytes: v.usedBytes,
          totalBytes: v.totalBytes,
        });
      }
    }
    return [...out, ...vmDisks()];
  };

  const readingAt = (subject: string): Date => {
    const m = /^(share|volume):([^/]+)\//.exec(subject);
    const at = m?.[2] ? instanceStates.get(m[2])?.readAt : null;
    return at ?? clock();
  };

  /**
   * The adapter's own history of a `volume:` subject, for a forecast with too few local samples
   * (spec 108 R3). Points at a time a local sample already has are left out: local wins. A failed
   * read adds nothing; the forecast then says what the local samples say.
   */
  const adapterHistory = async (
    subject: string,
    localTimes: Set<number>,
  ): Promise<SamplePoint[]> => {
    const m = /^volume:([^/]+)\/(.+)$/.exec(subject);
    const state = m?.[1] ? instanceStates.get(m[1]) : undefined;
    if (!m?.[2] || !state?.port.capabilities().history || !state.port.volumeHistory) return [];
    try {
      const deadline = new Date(clock().getTime() + readTimeoutMs);
      const rows = await state.port.volumeHistory(m[2], forecastOptions.windowDays, deadline);
      return rows
        .filter((p) => !localTimes.has(p.at.getTime()) && p.totalBytes > 0)
        .map((p) => ({ at: p.at, usedBytes: p.usedBytes, totalBytes: p.totalBytes }));
    } catch {
      return [];
    }
  };

  const forecastDetail = async (
    subject: string,
    reading: SubjectReading,
  ): Promise<ForecastDetail> => {
    const cached = forecasts.get(subject);
    if (cached) return cached;
    const now = clock();
    const history = await capacityHistory(opts.store, subject, {
      from: new Date(now.getTime() - forecastOptions.windowDays * DAY_MS),
      to: now,
    });
    const points: SamplePoint[] = [...history];
    if (history.length < forecastOptions.minSamples) {
      points.push(...(await adapterHistory(subject, new Set(history.map((h) => h.at.getTime())))));
    }
    // The live reading is real data: it counts once it is newer than the newest stored sample.
    const at = readingAt(subject);
    const newest = points.reduce<SamplePoint | undefined>(
      (n, p) => (!n || p.at.getTime() > n.at.getTime() ? p : n),
      undefined,
    );
    if (
      reading.usedBytes !== null &&
      reading.totalBytes !== null &&
      reading.totalBytes > 0 &&
      (!newest || at.getTime() > newest.at.getTime())
    ) {
      points.push({ at, usedBytes: reading.usedBytes, totalBytes: reading.totalBytes });
    }
    const f: Forecast = forecastOf(subject, points, now, forecastOptions);
    const detail: ForecastDetail = {
      ...f,
      points: points.map((p) => ({
        at: p.at.toISOString(),
        usedBytes: p.usedBytes,
        totalBytes: p.totalBytes,
      })),
    };
    forecasts.set(subject, detail);
    return detail;
  };

  // ---- views --------------------------------------------------------------------------------

  const instanceView = (s: InstanceState): StorageInstanceView => {
    const declared = declaredFor(s.port.instance);
    const seen = new Set((s.shares ?? []).map((sh) => sh.name));
    return {
      name: s.port.instance,
      kind: s.port.kind,
      capabilities: (({ volumes, shares, quotas }) => ({ volumes, shares, quotas }))(
        s.port.capabilities(),
      ),
      reachable: s.reachable,
      lastReadAt: s.readAt?.toISOString() ?? null,
      error: s.error,
      lastScanAt: s.scanAt?.toISOString() ?? null,
      nextScanAt: nextAt?.toISOString() ?? null,
      scanning: s.scanning !== null,
      accessMode: s.port.accessMode?.() ?? null,
      account: s.port.account?.() ?? null,
      shareCount: s.shares?.length ?? 0,
      hiddenCount: declared.filter((d) => !d.disabled && !seen.has(d.name)).length,
    };
  };

  const mountViews = (instance: string, name: string): ClientMountView[] =>
    [...mountEntries.values()]
      .filter((m) => m.declared.share === `${instance}/${name}`)
      .map((m) => ({
        host: m.declared.host,
        vm: m.declared.vm ?? null,
        mountPoint: m.declared.mountPoint,
        mode: m.declared.mode,
        state: m.probed?.state ?? "unreachable",
        latencyMs: m.probed?.latencyMs ?? null,
        at: (m.probed?.at ?? clock()).toISOString(),
      }));

  const shareView = async (s: InstanceState, sh: StorageShare): Promise<ShareView> => {
    const key = shareKeyOf(s.port.instance, sh.name);
    const f = await forecastDetail(key, {
      subject: key,
      usedBytes: sh.usedBytes,
      totalBytes: shareTotal(s, sh),
    });
    const vol = volumeOf(s, sh.volumeId);
    return {
      key,
      instance: s.port.instance,
      name: sh.name,
      volume: vol ? { id: vol.id, name: vol.name, status: vol.status } : null,
      protocols: [...sh.protocols],
      usedBytes: sh.usedBytes,
      quotaBytes: sh.quotaBytes,
      capacity: f.state,
      fillDate: f.fillDate,
      mounts: mountViews(s.port.instance, sh.name),
      at: sh.at.toISOString(),
    };
  };

  const allShares = async (): Promise<ShareView[]> => {
    const out: ShareView[] = [];
    for (const s of instanceStates.values()) {
      for (const sh of s.shares ?? []) out.push(await shareView(s, sh));
    }
    return out;
  };

  const volumeRows = async (): Promise<VolumeRow[]> => {
    const out: VolumeRow[] = [];
    for (const s of instanceStates.values()) {
      for (const v of s.volumes ?? []) {
        const key = `volume:${s.port.instance}/${v.id}`;
        const f = await forecastDetail(key, {
          subject: key,
          usedBytes: v.usedBytes,
          totalBytes: v.totalBytes,
        });
        out.push({
          type: "volume",
          key,
          instance: s.port.instance,
          name: v.name,
          status: v.status,
          usedBytes: v.usedBytes,
          totalBytes: v.totalBytes,
          capacity: f.state,
          fillDate: f.fillDate,
          at: v.at.toISOString(),
        });
      }
    }
    return out;
  };

  const vmDiskRows = async (): Promise<VmDiskRow[]> => {
    const out: VmDiskRow[] = [];
    const vms = opts.vms?.snapshot().vms ?? [];
    for (const r of vmDisks()) {
      const vmid = Number(/^vm:(\d+)\/disk$/.exec(r.subject)?.[1]);
      const f = await forecastDetail(r.subject, r);
      out.push({
        type: "vm-disk",
        key: r.subject,
        vm: vmid,
        name: vms.find((v) => v.ref.vmid === vmid)?.name ?? `VM ${vmid}`,
        usedBytes: r.usedBytes,
        totalBytes: r.totalBytes,
        capacity: f.state,
        fillDate: f.fillDate,
        at: clock().toISOString(),
      });
    }
    return out;
  };

  const instanceOrRefuse = (instance: string): InstanceState => {
    const s = instanceStates.get(instance);
    if (!s)
      throw new GateError("storage.unknown_instance", `no storage instance named ${instance}`);
    return s;
  };

  const sampler: SamplingLoop = createSamplingLoop({
    store: opts.store,
    clock,
    everyMs: opts.sampleEveryMs ?? 3_600_000,
    readings: () => readings(true),
    setTimer,
    clearTimer,
  });

  const sampleNow = async (): Promise<number> => {
    const n = await sampler.sampleNow();
    forecasts.clear();
    return n;
  };

  // ---- the check source ---------------------------------------------------------------------

  const intervalSec = Math.round(intervalMs / 1000);
  const checkSource: CheckSourcePort = {
    name: STORAGE_SOURCE_NAME,
    kind: "storage",
    capabilities: () => ({ conditions: true, interval: true, history: true }),
    listChecks: async (): Promise<SourceCheck[]> => {
      const out: SourceCheck[] = [];
      for (const m of mountEntries.values()) {
        const d = m.declared;
        out.push({
          id: mountCheckId(d),
          group: d.host,
          name: `mount ${d.mountPoint}`,
          kind: "share",
          intervalSec,
          results: [...(results.get(mountCheckId(d)) ?? [])],
          entity: `share:${d.share}`,
          ...(d.vm !== undefined ? { alsoEntities: [`vm:${d.vm}`] } : {}),
        });
      }
      for (const s of instanceStates.values()) {
        for (const v of s.volumes ?? []) {
          const id = volumeCheckId(s.port.instance, v.id);
          out.push({
            id,
            group: s.port.instance,
            name: `volume ${v.name}`,
            kind: "volume",
            intervalSec,
            results: [...(results.get(id) ?? [])],
            entity: null,
            alsoEntities: (s.shares ?? [])
              .filter((sh) => sh.volumeId === v.id)
              .map((sh) => shareKeyOf(s.port.instance, sh.name)),
          });
        }
      }
      return out;
    },
  };

  return {
    start() {
      if (running) return;
      running = true;
      void refreshNow().then(() => {
        if (running) sampler.start();
      });
    },
    stop() {
      running = false;
      if (timer !== null) clearTimer(timer);
      timer = null;
      sampler.stop();
    },
    refreshNow,
    rescan,
    sampleNow,

    async instanceShares(instance) {
      const s = instanceOrRefuse(instance);
      await loadAppRecords();
      return {
        instance: instanceView(s),
        note:
          s.port.accessMode?.() === "fileStation"
            ? "Only shares this account can read are listed."
            : null,
        stale: !s.reachable && s.shares !== null,
        entries: await entriesOf(s),
      };
    },

    async declareShare(actor, instance, request) {
      operatorOnly(actor);
      const s = instanceOrRefuse(instance);
      const parsed = shareNameSchema.safeParse(request.name);
      if (!parsed.success) {
        throw new GateError("storage.bad_share", "a share name has no slash or control character");
      }
      const name = parsed.data;
      await writeRecord(actor, instance, name, (prev) => {
        const live = prev && !prev.removed ? prev : undefined;
        return {
          note:
            request.note === undefined
              ? (live?.note ?? null)
              : request.note === null || request.note === ""
                ? null
                : request.note,
          disabled: request.disabled ?? live?.disabled ?? false,
          removed: false,
        };
      });
      const entry = (await entriesOf(s)).find((e) => e.name === name);
      if (!entry) throw new GateError("storage.unknown_share", `no share ${name} on ${instance}`);
      return entry;
    },

    async removeDeclaredShare(actor, instance, name) {
      operatorOnly(actor);
      instanceOrRefuse(instance);
      if (fileDeclared.has(declaredKey(instance, name))) {
        throw new GateError(
          "storage.share_from_file",
          `${name} is declared in the deployment file; disable it instead of removing it`,
        );
      }
      const rec = appRecords.get(declaredKey(instance, name));
      if (!rec || rec.removed) {
        throw new GateError("storage.unknown_share", `no declared share ${name} on ${instance}`);
      }
      await writeRecord(actor, instance, name, () => ({
        note: null,
        disabled: false,
        removed: true,
      }));
    },

    instances: () => [...instanceStates.values()].map(instanceView),

    probes: () =>
      [...probeEntries.values()].map((p) => ({
        name: p.cfg.port.name,
        kind: p.cfg.port.kind,
        remount: p.cfg.port.capabilities().remount,
        mounts: [...mountEntries.values()].filter((m) => m.declared.probe === p.cfg.port.name)
          .length,
        reachable: p.readAt !== null && p.error === null,
        lastReadAt: p.readAt?.toISOString() ?? null,
        error: p.error,
      })),

    shares: allShares,

    async share(instance, name) {
      if (instance === "" || name === "") {
        throw new GateError("storage.bad_share", "a share is <instance>/<share>");
      }
      const s = instanceOrRefuse(instance);
      const sh = s.shares?.find((x) => x.name === name);
      if (!sh) throw new GateError("storage.unknown_share", `no share ${name} on ${instance}`);
      const view = await shareView(s, sh);
      return {
        share: view,
        forecast: await forecastDetail(view.key, {
          subject: view.key,
          usedBytes: sh.usedBytes,
          totalBytes: shareTotal(s, sh),
        }),
      };
    },

    async forecast(subject) {
      const bad = (): GateError =>
        new GateError(
          "storage.bad_share",
          "a subject is share:<i>/<s>, volume:<i>/<id> or vm:<n>/disk",
        );
      const colon = subject.indexOf(":");
      if (colon <= 0) throw bad();
      const kind = subject.slice(0, colon);
      const rest = subject.slice(colon + 1);
      if (kind === "vm") {
        const m = /^([1-9][0-9]*)\/disk$/.exec(rest);
        if (!m) throw bad();
        const r = vmDisks().find((x) => x.subject === subject);
        if (!r) throw new GateError("storage.unknown_share", `no disk reading for ${subject}`);
        return forecastDetail(subject, r);
      }
      if (kind !== "share" && kind !== "volume") throw bad();
      const parts = parseSlash(rest);
      if (!parts) throw bad();
      const s = instanceOrRefuse(parts.head);
      if (kind === "share") {
        const sh = s.shares?.find((x) => x.name === parts.tail);
        if (!sh)
          throw new GateError("storage.unknown_share", `no share ${parts.tail} on ${parts.head}`);
        return forecastDetail(subject, {
          subject,
          usedBytes: sh.usedBytes,
          totalBytes: shareTotal(s, sh),
        });
      }
      const v = s.volumes?.find((x) => x.id === parts.tail);
      if (!v)
        throw new GateError("storage.unknown_share", `no volume ${parts.tail} on ${parts.head}`);
      return forecastDetail(subject, { subject, usedBytes: v.usedBytes, totalBytes: v.totalBytes });
    },

    async report() {
      const shares = await allShares();
      const subjects: StorageSubject[] = [
        ...shares.map((s) => ({ ...s, type: "share" as const })),
        ...(await volumeRows()),
        ...(await vmDiskRows()),
      ];
      return {
        subjects,
        instances: [...instanceStates.values()].map(instanceView),
        readAt: clock().toISOString(),
      };
    },

    checkSource: () => checkSource,

    remountTarget(host, mountPoint) {
      const m = mountEntries.get(mountKey(host, mountPoint));
      const probe = m ? probeEntries.get(m.declared.probe) : undefined;
      if (!m || !probe) return null;
      return { mount: m.declared, probe: probe.cfg.port, timeoutMs: probe.cfg.timeoutMs ?? 5_000 };
    },

    async reprobe(host, mountPoint) {
      const m = mountEntries.get(mountKey(host, mountPoint));
      const probe = m ? probeEntries.get(m.declared.probe) : undefined;
      if (!m || !probe) return null;
      const timeoutMs = probe.cfg.timeoutMs ?? 5_000;
      const out = await probe.cfg.port.probe(
        host,
        [{ mountPoint, mode: m.declared.mode }],
        new Date(clock().getTime() + timeoutMs * 2),
      );
      const p = out.find((x) => x.mountPoint === mountPoint) ?? null;
      if (p) recordMount(m, p);
      return p;
    },
  };
};
