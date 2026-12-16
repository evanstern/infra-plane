// The VM Overview's words (spec 160): one line per stack, the disk in one line, and the dots of the
// VM's tabs. Pure: no React, no fetching.
import type { CapacityPoint, CheckState } from "@infra-plane/contracts";
import { formatBytes } from "~/lib/resources";
import type { PillSpec } from "~/lib/runtime";
import { needsAttention, type TreeFlag, topFlag } from "~/lib/tree";
import type { VmStackRow } from "~/lib/vm-layout";

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** "2 of 2 containers running": a stack's running count in words. */
export function stackRowWords(
  stack: Pick<VmStackRow, "workloads" | "running" | "reachable">,
): string {
  if (!stack.reachable) return "Host not answering";
  if (stack.workloads === 0) return "No containers";
  return `${stack.running} of ${stack.workloads} ${stack.workloads === 1 ? "container" : "containers"} running`;
}

/** The state mark at the start of a stack's row: running, stopped (none up) or unknown (host silent). */
export function stackMark(
  stack: Pick<VmStackRow, "workloads" | "running" | "reachable">,
): PillSpec {
  if (!stack.reachable) return { family: "VM", state: "unknown" };
  if (stack.workloads > 0 && stack.running === 0) return { family: "VM", state: "stopped" };
  return { family: "VM", state: "running" };
}

export interface DiskLine {
  /** "38.0 GiB of 64.0 GiB used". */
  text: string;
  /** "grew 7.0 GiB in 30 days", or null when there is too little history. */
  growth: string | null;
  /** Whether samples exist, so the line opens to the chart. */
  chart: boolean;
}

const DAY_MS = 86_400_000;
const WINDOW_DAYS = 30;
const MIN_SPAN_DAYS = 2;
// A sample taken a moment before the window's edge still counts as the window's start.
const EDGE_SLACK_MS = 3_600_000;

function growthWords(points: readonly CapacityPoint[]): string | null {
  const last = points.at(-1);
  if (!last || points.length < 2) return null;
  const lastMs = Date.parse(last.at);
  const inWindow = points.filter(
    (p) => lastMs - Date.parse(p.at) <= WINDOW_DAYS * DAY_MS + EDGE_SLACK_MS,
  );
  const first = inWindow[0];
  if (!first || first === last) return null;
  const days = Math.round((lastMs - Date.parse(first.at)) / DAY_MS);
  if (!Number.isFinite(days) || days < MIN_SPAN_DAYS) return null;
  const delta = last.usedBytes - first.usedBytes;
  const shown = formatBytes(Math.abs(delta));
  if (shown === formatBytes(0)) return null;
  const span = `in ${plural(days, "day")}`;
  if (delta > 0) return `grew ${shown} ${span}`;
  if (delta < 0) return `shrank ${shown} ${span}`;
  return null;
}

/**
 * The disk as one line: use of size, and the growth over the history the Disk use chart reads.
 * Null when the adapter reports no use and no sample exists.
 */
export function diskLine(
  vm: { disk: { max: number; used?: number | null } },
  forecast: { points: readonly CapacityPoint[] } | null,
): DiskLine | null {
  const points = forecast?.points ?? [];
  const used = vm.disk.used ?? points.at(-1)?.usedBytes ?? null;
  if (used === null) return null;
  const total = vm.disk.max > 0 ? vm.disk.max : (points.at(-1)?.totalBytes ?? 0);
  return {
    text:
      total > 0
        ? `${formatBytes(used)} of ${formatBytes(total)} used`
        : `${formatBytes(used)} used`,
    growth: growthWords(points),
    chart: points.length > 0,
  };
}

/**
 * The flags that put a dot on a VM's tabs (spec 156 fed by spec 160): Health from the VM's own
 * checks, Backups from its backup flags. A flag shows only where `needsAttention` says so.
 */
export function vmTabFlags(input: {
  checkStates: readonly CheckState[];
  backupFlags: readonly string[];
}): Record<string, TreeFlag> {
  const attention = (flags: TreeFlag[]): TreeFlag | null =>
    topFlag(flags.filter((f) => needsAttention(f)));
  const health = attention(input.checkStates.map((state) => ({ family: "Check", state })));
  const backups = attention(input.backupFlags.map((state) => ({ family: "Backup flag", state })));
  return {
    ...(health ? { health } : {}),
    ...(backups ? { backups } : {}),
  };
}
