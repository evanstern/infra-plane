// storage.will-fill (spec 060, contracts/surfaces.md): a share, volume or VM disk that is filling
// or full. This week; the pill is Capacity filling or full. The title is "<subject> will fill
// around <date>" or "<subject> is <n>% full"; the body is the chart of the samples with the dashed
// forecast and the total as the threshold. The next action opens the share or the VM.
import type { ChartPayload, ForecastDetail, StorageSubject } from "@infra-plane/contracts";
import {
  type EvidenceRow,
  fingerprintOf,
  type InboxEntity,
  type InboxItem,
  type InboxLink,
} from "../../../domain/inbox.js";
import type { InboxKind, StorageFact } from "../types.js";

const GB = 1_000_000_000;
const DAY_MS = 86_400_000;
/** Points of the used series in the body; the table behind the chart has one row per point. */
const MAX_POINTS = 120;

export const STORAGE_REPORT: InboxLink = {
  label: "Storage report",
  href: "/estate/reports/storage",
};

/** `1500 GB`, `2 TB`: decimal units, at most one decimal. */
const bytesText = (bytes: number): string => {
  const trim = (n: number): string => String(Math.round(n * 10) / 10);
  if (bytes >= 1000 * GB) return `${trim(bytes / (1000 * GB))} TB`;
  return `${trim(bytes / GB)} GB`;
};

const gb = (bytes: number): number => Math.round((bytes / GB) * 100) / 100;

const sharePath = (key: string): string =>
  `/estate/shares/${key
    .slice("share:".length)
    .split("/")
    .map((p) => encodeURIComponent(p))
    .join("/")}`;

interface Place {
  /** What the subject is called in a title. */
  readonly name: string;
  readonly entity: InboxEntity;
  readonly action: InboxLink;
  readonly source: string;
}

const placeOf = (s: StorageSubject): Place => {
  if (s.type === "share") {
    const name = `${s.instance}/${s.name}`;
    const href = sharePath(s.key);
    return {
      name,
      entity: { kind: "share", id: s.key, name, href },
      action: { label: "Open the share", href },
      source: `storage: ${s.instance}`,
    };
  }
  if (s.type === "vm-disk") {
    const href = `/estate/vms/${s.vm}`;
    return {
      name: `${s.name} disk`,
      entity: { kind: "vm", id: String(s.vm), name: s.name, href },
      action: { label: "Open the VM", href },
      source: "storage: VM disk",
    };
  }
  const name = `${s.instance}/${s.name}`;
  return {
    name,
    entity: { kind: "volume", id: s.key, name, href: STORAGE_REPORT.href },
    action: { label: "Open the Storage report", href: STORAGE_REPORT.href },
    source: `storage: ${s.instance}`,
  };
};

/** Every n-th point, keeping the newest, so the chart holds at most `MAX_POINTS`. */
const thin = <T>(points: readonly T[]): T[] => {
  if (points.length <= MAX_POINTS) return [...points];
  const step = Math.ceil(points.length / MAX_POINTS);
  const out = points.filter((_, i) => (points.length - 1 - i) % step === 0);
  return out;
};

const chartOf = (f: ForecastDetail): ChartPayload | null => {
  const last = f.points[f.points.length - 1];
  if (!last) return null;
  const used = thin(f.points).map((p) => ({ t: p.at, v: gb(p.usedBytes) }));
  const series: ChartPayload["series"] = [{ label: "Used", points: used }];
  if (f.fillDate !== null && f.slopeBytesPerDay !== null && f.slopeBytesPerDay > 0) {
    const lastMs = Date.parse(last.at);
    const horizonEnd = lastMs + f.horizonDays * DAY_MS;
    const fillMs = Date.parse(f.fillDate);
    const reachesTotal = fillMs <= horizonEnd;
    const endMs = reachesTotal ? fillMs : horizonEnd;
    const endBytes = reachesTotal
      ? last.totalBytes
      : Math.min(last.totalBytes, last.usedBytes + f.slopeBytesPerDay * f.horizonDays);
    series.push({
      label: "Forecast",
      points: [
        { t: last.at, v: gb(last.usedBytes) },
        { t: new Date(endMs).toISOString(), v: gb(endBytes) },
      ],
    });
  }
  const pct = Math.round((last.usedBytes / last.totalBytes) * 100);
  return {
    series,
    threshold: { label: "Total", value: gb(last.totalBytes) },
    unit: "GB",
    lastValueText: `${bytesText(last.usedBytes)} of ${bytesText(last.totalBytes)} used (${pct}%)`,
    table: {
      columns: [
        { key: "at", label: "Read", type: "time" },
        { key: "usedGb", label: "Used (GB)", type: "number" },
        { key: "totalGb", label: "Total (GB)", type: "number" },
      ],
      rows: thin(f.points).map((p) => ({
        at: p.at,
        usedGb: gb(p.usedBytes),
        totalGb: gb(p.totalBytes),
      })),
    },
  };
};

const itemOf = (fact: StorageFact, now: Date): InboxItem | null => {
  const { subject, forecast: f } = fact;
  if (f.state !== "filling" && f.state !== "full") return null;
  const place = placeOf(subject);
  const last = f.points[f.points.length - 1];
  const readAt = last ? new Date(last.at) : now;
  const full = f.state === "full";
  const pct = Math.round(f.usedPct ?? 0);
  const fillDay = f.fillDate?.slice(0, 10) ?? null;
  const row = (text: string): EvidenceRow => ({
    fact: text,
    source: place.source,
    at: readAt,
    stale: fact.stale,
  });
  const evidence: EvidenceRow[] = [];
  if (last) {
    evidence.push(row(`Used: ${bytesText(last.usedBytes)} (${f.usedPct === null ? "?" : pct}%)`));
    evidence.push(row(`Total: ${bytesText(last.totalBytes)}`));
  }
  evidence.push(
    row(
      f.slopeBytesPerDay === null
        ? "Growth: not fitted; there is not enough history yet"
        : `Growth: ${bytesText(f.slopeBytesPerDay)} a day`,
    ),
  );
  evidence.push(
    row(
      `Window: ${f.windowDays} days, ${f.samples} samples over ${Math.round(f.spanDays * 10) / 10} days`,
    ),
  );
  evidence.push(row(`Newest sample read at ${readAt.toISOString()}`));

  const chart = chartOf(f);
  return {
    id: `storage.will-fill:${subject.key}`,
    kind: "storage.will-fill",
    group: "this-week",
    pill: { family: "Capacity", state: f.state },
    title:
      full || fillDay === null
        ? `${place.name} is ${pct}% full`
        : `${place.name} will fill around ${fillDay}`,
    entity: place.entity,
    since: null,
    sinceWord: "forecast",
    deadline: f.fillDate === null ? null : new Date(f.fillDate),
    rankReason: full
      ? `This week: ${place.name} is at ${pct}% of its size and may stop taking writes.`
      : `This week: ${place.name} is on course to fill around ${fillDay}, from ${f.samples} samples over the last ${f.windowDays} days.`,
    fingerprint: fingerprintOf([
      "storage.will-fill",
      subject.key,
      f.state,
      full ? null : (fillDay?.slice(0, 7) ?? null),
    ]),
    action: place.action,
    secondary: null,
    evidence,
    report: STORAGE_REPORT,
    note: null,
    ...(chart ? { body: { kind: "chart" as const, chart } } : {}),
  };
};

export const storageWillFill: InboxKind = {
  id: "storage.will-fill",
  group: "this-week",
  collect: (ctx) =>
    (ctx.storage ?? []).flatMap((fact) => {
      const item = itemOf(fact, ctx.now);
      return item ? [item] : [];
    }),
};
