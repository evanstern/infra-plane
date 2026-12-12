// Storage health in the web app (spec 060): addresses, words and pill specs for shares, mounts and
// capacity. Pure: no React, no fetching.
import type {
  CapacityState,
  ClientMountView,
  MountState,
  StorageInstanceView,
  StorageSubject,
} from "@infra-plane/contracts";
import { formatAgo, formatTime } from "@infra-plane/ui/lib/format";
import type { PillSpec } from "~/lib/runtime";

/** `/estate/shares`: the Shares page, every instance with its shares (spec 082 D5). */
export const SHARES_ADDRESS = "/estate/shares";

/** `/estate/shares/<instance>`: one instance's shares. */
export const instanceAddress = (instance: string): string =>
  `${SHARES_ADDRESS}/${encodeURIComponent(instance)}`;

/** "Last scanned 14:02:11 (3 min ago)", or "Not scanned yet". */
export function lastScannedText(at: string | null, nowMs: number): string {
  if (at === null) return "Not scanned yet";
  return nowMs > 0
    ? `Last scanned ${formatTime(at)} (${formatAgo(at, nowMs)})`
    : `Last scanned ${formatTime(at)}`;
}

/** "Next scan 14:03:11", or "No scan scheduled". */
export const nextScanText = (at: string | null): string =>
  at === null ? "No scan scheduled" : `Next scan ${formatTime(at)}`;

/** The instance's health in a word for its header: reachable, or unreachable with the reason. */
export const instanceHealthText = (i: Pick<StorageInstanceView, "reachable" | "error">): string =>
  i.reachable ? "Reachable" : `Unreachable${i.error ? ` (${i.error})` : ""}`;

/** "3 shares" or "3 shares, 1 not visible". */
export function shareCountText(i: Pick<StorageInstanceView, "shareCount" | "hiddenCount">): string {
  const n = `${i.shareCount} ${i.shareCount === 1 ? "share" : "shares"}`;
  return i.hiddenCount > 0 ? `${n}, ${i.hiddenCount} not visible` : n;
}

/** `/estate/shares/<instance>/<share>`; each part is encoded. */
export const shareAddress = (instance: string, share: string): string =>
  `/estate/shares/${encodeURIComponent(instance)}/${encodeURIComponent(share)}`;

/** The address of a share key `share:<instance>/<share>`; null for any other key. */
export function shareKeyAddress(key: string): string | null {
  const parsed = parseShareKey(key);
  return parsed ? shareAddress(parsed.instance, parsed.share) : null;
}

export function parseShareKey(key: string): { instance: string; share: string } | null {
  const m = /^share:([^/]+)\/(.+)$/.exec(key);
  return m?.[1] && m[2] ? { instance: m[1], share: m[2] } : null;
}

export const STORAGE_REPORT_ADDRESS = "/estate/reports/storage";

const GB = 1_000_000_000;
const TB = 1000 * GB;

/** `1.5 TB`, `30 GB`: decimal units, as the NAS reports them; "-" for unknown. */
export function bytesText(bytes: number | null): string {
  if (bytes === null) return "-";
  const trim = (n: number): string => String(Math.round(n * 10) / 10);
  if (bytes >= TB) return `${trim(bytes / TB)} TB`;
  if (bytes >= GB) return `${trim(bytes / GB)} GB`;
  return `${trim(bytes / 1_000_000)} MB`;
}

export const capacityPill = (state: CapacityState): PillSpec => ({
  family: "Capacity",
  state,
});

/** A mount's state as a Check pill with the mount's own word as detail. */
export function mountPill(state: MountState): PillSpec {
  if (state === "ok") return { family: "Check", state: "up" };
  if (state === "unreachable") return { family: "Check", state: "silent", detail: state };
  return { family: "Check", state: "down", detail: state };
}

/** A mount that can be remounted: it does not answer, is not mounted or is mounted wrongly. */
export const canRemount = (m: Pick<ClientMountView, "state">): boolean =>
  m.state === "stale" || m.state === "missing" || m.state === "read-only";

/** `61%` of used over total, or "-". */
export function percentText(used: number | null, total: number | null): string {
  if (used === null || total === null || total <= 0) return "-";
  return `${Math.round((used / total) * 100)}%`;
}

/** `1.5 TB of 2 TB (75%)`, or just `1.5 TB` when the size is not known (a share with no quota). */
export function usageText(used: number | null, total: number | null): string {
  if (total === null || total <= 0) return bytesText(used);
  return `${bytesText(used)} of ${bytesText(total)} (${percentText(used, total)})`;
}

/** The forecast in a sentence: the fill date, or why there is none. */
export function forecastText(f: {
  state: CapacityState;
  fillDate: string | null;
  samples: number;
  spanDays: number;
}): string {
  if (f.state === "unknown") {
    return `Not enough history yet (${Math.floor(f.spanDays)} days)`;
  }
  if (f.state === "full") return "Full: use is at or over the limit";
  if (f.fillDate === null) return "No fill date: use is flat or shrinking";
  return `Fills around ${f.fillDate.slice(0, 10)}`;
}

export interface SubjectView {
  readonly key: string;
  readonly type: StorageSubject["type"];
  readonly name: string;
  readonly instance: string | null;
  readonly usedBytes: number | null;
  readonly totalBytes: number | null;
  readonly capacity: CapacityState;
  readonly fillDate: string | null;
  readonly href: string | null;
}

/** A report subject as one row: the same words whatever the subject is. */
export function subjectView(s: StorageSubject): SubjectView {
  if (s.type === "share") {
    return {
      key: s.key,
      type: s.type,
      name: `${s.instance}/${s.name}`,
      instance: s.instance,
      usedBytes: s.usedBytes,
      totalBytes: s.quotaBytes ?? null,
      capacity: s.capacity,
      fillDate: s.fillDate,
      href: shareAddress(s.instance, s.name),
    };
  }
  if (s.type === "volume") {
    return {
      key: s.key,
      type: s.type,
      name: `${s.instance}/${s.name}`,
      instance: s.instance,
      usedBytes: s.usedBytes,
      totalBytes: s.totalBytes,
      capacity: s.capacity,
      fillDate: s.fillDate,
      href: null,
    };
  }
  return {
    key: s.key,
    type: s.type,
    name: s.name,
    instance: null,
    usedBytes: s.usedBytes,
    totalBytes: s.totalBytes,
    capacity: s.capacity,
    fillDate: s.fillDate,
    href: `/estate/vms/${s.vm}`,
  };
}

export const SUBJECT_TYPE_LABEL: Record<StorageSubject["type"], string> = {
  share: "Share",
  volume: "Volume",
  "vm-disk": "VM disk",
};

export interface SubjectFilter {
  instance?: string;
  state?: CapacityState | "";
}

/** The subjects that match the filters; an instance filter leaves out VM disks (they have none). */
export function filterSubjects(
  subjects: readonly SubjectView[],
  filter: SubjectFilter,
): SubjectView[] {
  return subjects.filter(
    (s) =>
      (!filter.instance || s.instance === filter.instance) &&
      (!filter.state || s.capacity === filter.state),
  );
}

const CAPACITY_RANK: Record<CapacityState, number> = { full: 0, filling: 1, unknown: 2, ok: 3 };

/** Full first, then filling (soonest fill date first), then unknown, then ok; then by name. */
export function sortSubjects(subjects: readonly SubjectView[]): SubjectView[] {
  return [...subjects].sort(
    (a, b) =>
      CAPACITY_RANK[a.capacity] - CAPACITY_RANK[b.capacity] ||
      (a.fillDate ?? "9999").localeCompare(b.fillDate ?? "9999") ||
      a.name.localeCompare(b.name),
  );
}
