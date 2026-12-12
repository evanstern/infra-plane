// Live-state context source over the storage service (spec 060, ADR-0015). It imports the core
// only. Items are never stored and no NAS or host is contacted by a question: every read is the
// storage service's last good state, and the version of an item is the oldest instance read time,
// so a citation is "as of <time>" and an unreachable instance is said to be unreachable in the
// text, with the time of its last good read. Two kinds of item: the whole report, and one item per
// share (its volume, use, quota, Capacity state, forecast and client mounts).
import {
  type ContextSourcePort,
  type CurrentVersion,
  isGateError,
  type SourceCapabilities,
  type SourceHit,
  type SourceItem,
  type SourceRef,
  type StorageService,
} from "@infra-plane/core";

type Service = Pick<StorageService, "report" | "share" | "instances">;
type Report = Awaited<ReturnType<Service["report"]>>;
type ShareDetail = Awaited<ReturnType<Service["share"]>>;

export interface StorageSourceOptions {
  /** Stable name shown to the operator. Default "storage". */
  readonly name?: string;
  /** Base URL of this UI, for citation links. Null or absent: items carry no link. */
  readonly uiBaseUrl?: string | null;
  readonly clock?: () => Date;
}

const CAPABILITIES: SourceCapabilities = {
  currentVersion: true,
  versionBasis: "live",
  kind: "live",
};

/** Words that make the whole report relevant. */
const REPORT_WORDS = new Set([
  "storage",
  "share",
  "shares",
  "nas",
  "volume",
  "volumes",
  "disk",
  "disks",
  "capacity",
  "space",
  "quota",
  "full",
  "fill",
  "fills",
  "filling",
  "forecast",
  "mount",
  "mounts",
  "mounted",
  "remount",
  "stale",
  "nfs",
  "smb",
  "synology",
]);

const wordsOf = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

const mentions = (textWords: readonly string[], name: string): boolean => {
  const n = wordsOf(name);
  if (n.length === 0) return false;
  for (let i = 0; i + n.length <= textWords.length; i++) {
    if (n.every((w, j) => textWords[i + j] === w)) return true;
  }
  return false;
};

const GB = 1_000_000_000;
const bytesText = (n: number | null): string => {
  if (n === null) return "not reported";
  const trim = (v: number): string => String(Math.round(v * 10) / 10);
  return n >= 1000 * GB ? `${trim(n / (1000 * GB))} TB` : `${trim(n / GB)} GB`;
};

const day = (iso: string | null): string | null => (iso === null ? null : iso.slice(0, 10));

const shareId = (instance: string, name: string): string =>
  `share/${encodeURIComponent(instance)}/${encodeURIComponent(name)}`;
const locatorOf = (id: string): string => `live:${id}`;

const parseShareId = (id: string): { instance: string; name: string } | null => {
  const m = /^share\/([^/]+)\/(.+)$/.exec(id);
  if (!m) return null;
  try {
    return {
      instance: decodeURIComponent(m[1] as string),
      name: decodeURIComponent(m[2] as string),
    };
  } catch {
    return null;
  }
};

const instanceLine = (i: Report["instances"][number]): string =>
  i.reachable
    ? `instance ${i.name} | kind ${i.kind} | reachable | Read: ${i.lastReadAt ?? "never"}`
    : i.lastReadAt === null
      ? `instance ${i.name} | kind ${i.kind} | unreachable | Read: never; it has not answered yet${i.error ? `: ${i.error}` : ""}`
      : `instance ${i.name} | kind ${i.kind} | unreachable | last good read ${i.lastReadAt}${i.error ? `; ${i.error}` : ""}`;

type ShareRow = Extract<Report["subjects"][number], { type: "share" }>;

const mountText = (m: ShareRow["mounts"][number]): string => `${m.host}:${m.mountPoint} ${m.state}`;

const fillText = (fillDate: string | null): string =>
  fillDate === null ? "no fill date" : `fills around ${day(fillDate)}`;

const shareLine = (s: ShareRow): string =>
  [
    `share ${s.instance}/${s.name}`,
    `used ${bytesText(s.usedBytes)}`,
    `quota ${s.quotaBytes === null ? "none" : bytesText(s.quotaBytes)}`,
    `capacity ${s.capacity}`,
    fillText(s.fillDate),
    s.volume ? `volume ${s.volume.name} (${s.volume.status})` : "volume not reported",
    s.mounts.length > 0 ? `mounts: ${s.mounts.map(mountText).join(", ")}` : "no declared mounts",
    `Read: ${s.at}`,
  ].join(" | ");

const oldestRead = (instances: Report["instances"]): Date | null => {
  const reads = instances.flatMap((i) => (i.lastReadAt ? [Date.parse(i.lastReadAt)] : []));
  return reads.length === 0 ? null : new Date(Math.min(...reads));
};

export const createStorageSource = (
  service: Service,
  options: StorageSourceOptions = {},
): ContextSourcePort => {
  const clock = options.clock ?? (() => new Date());
  const base = options.uiBaseUrl ? options.uiBaseUrl.replace(/\/+$/, "") : null;

  const empty = (r: Report): boolean => r.instances.length === 0;

  const item = (
    id: string,
    title: string,
    content: string,
    instances: Report["instances"],
    path: string,
  ): SourceItem => {
    const at = oldestRead(instances) ?? clock();
    return {
      id,
      title,
      content,
      ref: {
        locator: locatorOf(id),
        version: at.toISOString(),
        url: base ? `${base}${path}` : null,
      },
      updatedAt: at,
      kind: "live",
    };
  };

  const reportItem = (r: Report): SourceItem => {
    const shares = r.subjects.filter((s): s is ShareRow => s.type === "share");
    const volumes = r.subjects.filter((s) => s.type === "volume");
    const disks = r.subjects.filter((s) => s.type === "vm-disk");
    const count = (state: string) => r.subjects.filter((s) => s.capacity === state).length;
    const lines = [
      `Storage report: ${r.instances.length} instances, ${shares.length} shares, ${volumes.length} volumes, ${disks.length} VM disks; capacity filling ${count("filling")}, full ${count("full")}`,
      ...r.instances.map(instanceLine),
      ...shares.map(shareLine),
      ...volumes.map((v) =>
        v.type === "volume"
          ? `volume ${v.instance}/${v.name} | status ${v.status} | used ${bytesText(v.usedBytes)} of ${bytesText(v.totalBytes)} | capacity ${v.capacity} | ${fillText(v.fillDate)} | Read: ${v.at}`
          : "",
      ),
      ...disks.map((d) =>
        d.type === "vm-disk"
          ? `vm disk ${d.name} (${d.key}) | used ${bytesText(d.usedBytes)} of ${bytesText(d.totalBytes)} | capacity ${d.capacity} | ${fillText(d.fillDate)} | Read: ${d.at}`
          : "",
      ),
    ];
    return item(
      "report",
      "Storage report",
      lines.join("\n"),
      r.instances,
      "/estate/reports/storage",
    );
  };

  const shareItem = (d: ShareDetail, r: Report): SourceItem => {
    const s = d.share;
    const f = d.forecast;
    const lines = [
      `Share ${s.instance}/${s.name}`,
      `Capacity: ${s.capacity}${s.fillDate ? `; fills around ${day(s.fillDate)}` : ""}`,
      `Used: ${bytesText(s.usedBytes)}${f.usedPct === null ? "" : ` (${Math.round(f.usedPct)}%)`}; quota ${s.quotaBytes === null ? "none" : bytesText(s.quotaBytes)}`,
      f.slopeBytesPerDay === null
        ? "Growth: not fitted; there is not enough history yet"
        : `Growth: ${bytesText(f.slopeBytesPerDay)} a day`,
      `Window: ${f.windowDays} days, ${f.samples} samples over ${Math.round(f.spanDays * 10) / 10} days`,
      s.volume ? `Volume: ${s.volume.name} (${s.volume.status})` : "Volume: not reported",
      `Protocols: ${s.protocols.join(", ")}`,
      ...(s.mounts.length > 0
        ? s.mounts.map(
            (m) =>
              `Mount ${m.host}:${m.mountPoint} (${m.mode}): ${m.state}${m.latencyMs === null ? "" : `, ${m.latencyMs} ms`} | Read: ${m.at}`,
          )
        : ["No client mounts are declared for this share."]),
      ...r.instances.filter((i) => i.name === s.instance).map(instanceLine),
      `Read: ${s.at}`,
    ];
    return item(
      shareId(s.instance, s.name),
      `Share ${s.instance}/${s.name}`,
      lines.join("\n"),
      r.instances.filter((i) => i.name === s.instance),
      `/estate/shares/${encodeURIComponent(s.instance)}/${encodeURIComponent(s.name)}`,
    );
  };

  const fetchShare = async (id: string): Promise<SourceItem | null> => {
    const parsed = parseShareId(id);
    if (parsed === null) return null;
    try {
      const [detail, report] = await Promise.all([
        service.share(parsed.instance, parsed.name),
        service.report(),
      ]);
      return shareItem(detail, report);
    } catch (e) {
      if (isGateError(e)) return null;
      throw e;
    }
  };

  return {
    name: options.name ?? "storage",
    capabilities: () => CAPABILITIES,

    async search(query): Promise<SourceHit[]> {
      const q = wordsOf(query);
      const r = await service.report();
      if (empty(r)) return [];
      const hits: Omit<SourceHit, "rank">[] = [];
      if (q.some((w) => REPORT_WORDS.has(w))) {
        const attention = r.subjects.filter(
          (s) => s.capacity === "filling" || s.capacity === "full",
        );
        hits.push({
          id: "report",
          title: "Storage report",
          snippet: `${r.instances.length} instances, ${r.subjects.length} subjects, ${attention.length} filling or full`,
        });
      }
      const named = r.subjects
        .filter((s): s is ShareRow => s.type === "share")
        .filter((s) => mentions(q, s.name) || mentions(q, `${s.instance}/${s.name}`))
        .sort((a, b) => a.key.localeCompare(b.key));
      for (const s of named.slice(0, 8)) {
        hits.push({
          id: shareId(s.instance, s.name),
          title: `Share ${s.instance}/${s.name}`,
          snippet: `capacity ${s.capacity}, ${s.mounts.length} mounts`,
        });
      }
      return hits.map((h, i) => ({ ...h, rank: i + 1 }));
    },

    async fetch(id): Promise<SourceItem | null> {
      if (id === "report") {
        const r = await service.report();
        return empty(r) ? null : reportItem(r);
      }
      return fetchShare(id);
    },

    async currentVersion(ref: SourceRef): Promise<CurrentVersion> {
      // A live read is always current: its version is the read time, so it is never stale. The
      // only other answer is that the thing no longer exists.
      const id = ref.locator.replace(/^live:/, "");
      if (id === "report") return { known: true, version: ref.version };
      try {
        return (await fetchShare(id))
          ? { known: true, version: ref.version }
          : { known: false, reason: "gone" };
      } catch {
        return { known: false, reason: "unreachable" };
      }
    },
  };
};
