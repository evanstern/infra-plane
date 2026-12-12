// Right-sizing rules (spec 062, research R3). Pure: allocation, a week of metric points and the
// disk's used share in; hints out. CPU and memory rules need at least three days of points; the
// disk rule reads the hypervisor's current used share and needs no history.
import type { HintView } from "@infra-plane/contracts";
import type { MetricPoint, VmResources } from "../ports/hypervisor.js";

const DAY_MS = 86_400_000;
const MIN_SPAN_MS = 3 * DAY_MS;
const MEM_STEP_MIB = 1024;

/** Nearest-rank 95th percentile; null for no values. */
export const p95 = (values: readonly number[]): number | null => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(0.95 * sorted.length) - 1)] ?? null;
};

const nums = (xs: readonly (number | null)[]): number[] =>
  xs.filter((x): x is number => x !== null && Number.isFinite(x));

const pct = (n: number): string => `${Math.round(n)}%`;

export interface HintInput {
  readonly resources: VmResources;
  /** The `week` series, oldest first. */
  readonly points: readonly MetricPoint[];
  /** The hypervisor's used share of the VM's disk, 0 to 100; null when unknown. */
  readonly diskUsedPct: number | null;
}

export const computeHints = (input: HintInput): HintView[] => {
  const { resources, points, diskUsedPct } = input;
  const hints: HintView[] = [];

  const times = points.map((p) => p.at.getTime());
  const span = times.length === 0 ? 0 : Math.max(...times) - Math.min(...times);
  if (span >= MIN_SPAN_MS) {
    const days = Math.floor(span / DAY_MS);
    const vcpus = resources.cores * resources.sockets;

    const cpu = p95(nums(points.map((p) => p.cpuPct)));
    if (cpu !== null && cpu < 25 && vcpus >= 4) {
      const proposed = Math.max(1, Math.ceil(((cpu / 100) * vcpus) / 0.6));
      hints.push({
        kind: "cpu-over",
        severity: "info",
        sentence: `CPU is over-allocated: ${vcpus} vCPUs, but 95% of the time under ${pct(cpu)} is used; ${proposed} would do.`,
        evidence: `p95 CPU ${pct(cpu)} of ${vcpus} vCPUs over ${days} days`,
        proposal: { cores: proposed },
      });
    }

    const mem = p95(nums(points.map((p) => p.memPct)));
    if (mem !== null && mem > 90) {
      const proposed = Math.ceil((resources.memoryMiB * 1.5) / MEM_STEP_MIB) * MEM_STEP_MIB;
      hints.push({
        kind: "mem-over",
        severity: mem >= 98 ? "critical" : "warning",
        sentence: `Memory is short: 95% of the time ${pct(mem)} or more of ${resources.memoryMiB} MiB is used; ${proposed} MiB would give headroom.`,
        evidence: `p95 memory ${pct(mem)} of ${resources.memoryMiB} MiB over ${days} days`,
        proposal: { memoryMiB: proposed },
      });
    } else if (mem !== null && mem < 30 && resources.memoryMiB >= 4096) {
      const proposed = Math.ceil(resources.memoryMiB / 2);
      hints.push({
        kind: "mem-under",
        severity: "info",
        sentence: `Memory is over-allocated: ${resources.memoryMiB} MiB, but 95% of the time under ${pct(mem)} is used; ${proposed} MiB would do.`,
        evidence: `p95 memory ${pct(mem)} of ${resources.memoryMiB} MiB over ${days} days`,
        proposal: { memoryMiB: proposed },
      });
    }
  }

  const disk = resources.disks[0];
  if (diskUsedPct !== null && diskUsedPct >= 90 && disk) {
    const proposed = Math.ceil(disk.sizeGiB * 1.25);
    hints.push({
      kind: "disk-full",
      severity: diskUsedPct >= 95 ? "critical" : "warning",
      sentence: `Disk ${disk.id} is ${pct(diskUsedPct)} full; growing it to ${proposed} GiB would give room.`,
      evidence: `${pct(diskUsedPct)} of ${disk.sizeGiB} GiB used, as the hypervisor reports`,
      proposal: { newSizeGiB: proposed },
    });
  }
  return hints;
};
