// storage.will-fill (spec 060, contracts/surfaces.md): a share, volume or VM disk that is filling
// or full. This week; the pill is Capacity filling or full. The title is "<subject> will fill
// around <date>" or "<subject> is <n>% full"; the body is the chart of the samples with the dashed
// forecast and the total as the threshold. The next action opens the share or the VM.
import { type StorageSubject, storageBytesText, storageChart } from "@infra-plane/contracts";
import {
  type EvidenceRow,
  fingerprintOf,
  type InboxEntity,
  type InboxItem,
  type InboxLink,
} from "../../../domain/inbox.js";
import type { InboxKind, StorageFact } from "../types.js";

export const STORAGE_REPORT: InboxLink = {
  label: "Storage report",
  href: "/estate/reports/storage",
};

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
    evidence.push(
      row(`Used: ${storageBytesText(last.usedBytes)} (${f.usedPct === null ? "?" : pct}%)`),
    );
    evidence.push(row(`Total: ${storageBytesText(last.totalBytes)}`));
  }
  evidence.push(
    row(
      f.slopeBytesPerDay === null
        ? "Growth: not fitted; there is not enough history yet"
        : `Growth: ${storageBytesText(f.slopeBytesPerDay)} a day`,
    ),
  );
  evidence.push(
    row(
      `Window: ${f.windowDays} days, ${f.samples} samples over ${Math.round(f.spanDays * 10) / 10} days`,
    ),
  );
  evidence.push(row(`Newest sample read at ${readAt.toISOString()}`));

  const chart = storageChart(f);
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
