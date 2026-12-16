// The entity head's brief (spec 142): one sentence and up to three key facts per kind, built from
// the data the page's loader already has. Plain functions, never a model. A kind that has no value
// for a fact leaves the fact out rather than guess.
import type {
  CatalogEntryView,
  DeviceView,
  EngineDetail,
  ForecastDetail,
  InventoryNode,
  InventoryVm,
  RuntimeHostState,
  ShareDetail,
  StackDetail,
} from "@infra-plane/contracts";
import type { HeadDetail, HeadFact } from "~/components/shell/entity-frame";
import { formatBytes } from "~/lib/resources";
import { placementText } from "~/lib/services";

export interface Brief {
  sentence: string;
  facts: HeadFact[];
  details: HeadDetail[];
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** "12 days", "3 hours", "5 minutes": an uptime in words for a sentence. */
export function uptimeWords(seconds: number): string {
  const days = Math.floor(seconds / 86_400);
  if (days >= 1) return plural(days, "day");
  const hours = Math.floor(seconds / 3600);
  if (hours >= 1) return plural(hours, "hour");
  return plural(Math.max(1, Math.floor(seconds / 60)), "minute");
}

const pct = (value: number, max: number): number =>
  max > 0 ? Math.max(0, Math.min(100, Math.round((value / max) * 100))) : 0;

/** A bar fills amber from this share of its maximum. */
const WARN_AT = 90;

/**
 * The VM's brief. `stackCount` is the stacks that run on it. `diskUsedBytes` is the adapter's
 * disk use, else the latest sample of the disk forecast; without either the disk shows its size
 * and no bar.
 */
export function vmBrief(
  vm: InventoryVm,
  opts: { stackCount: number; diskForecast?: ForecastDetail | null },
): Brief {
  const running = vm.status === "running";
  const stacks = opts.stackCount;
  const sentence = running
    ? `Running on ${vm.node} for ${uptimeWords(vm.uptimeSec)}.${
        stacks > 0 ? ` ${plural(stacks, "stack")} ${stacks === 1 ? "runs" : "run"} here.` : ""
      }`
    : `${vm.status === "stopped" ? "Stopped" : `Not running (${vm.status})`} on ${vm.node}.${
        stacks > 0 ? ` ${plural(stacks, "stack")} ${stacks === 1 ? "is" : "are"} placed here.` : ""
      }`;

  const cores = plural(vm.cpu.count, "core");
  const cpuPct = Math.round((vm.cpu.used * 100) / Math.max(1, vm.cpu.count));
  const memPct = pct(vm.memory.used, vm.memory.max);
  const lastSample = opts.diskForecast?.points.at(-1)?.usedBytes ?? null;
  const diskUsed = vm.disk.used ?? lastSample;

  const facts: HeadFact[] = [
    running
      ? {
          label: "CPU",
          value: `${cpuPct}%`,
          note: `of ${cores}`,
          bar: { value: cpuPct, max: 100, warn: cpuPct >= WARN_AT },
        }
      : { label: "CPU", value: cores },
    running
      ? {
          label: "Memory",
          value: `${memPct}%`,
          note: `of ${formatBytes(vm.memory.max)}`,
          bar: { value: memPct, max: 100, warn: memPct >= WARN_AT },
        }
      : { label: "Memory", value: formatBytes(vm.memory.max) },
    diskUsed !== null && vm.disk.max > 0
      ? {
          label: "Disk",
          value: `${formatBytes(diskUsed)} of ${formatBytes(vm.disk.max)}`,
          bar: {
            value: diskUsed,
            max: vm.disk.max,
            warn: pct(diskUsed, vm.disk.max) >= WARN_AT,
          },
        }
      : { label: "Disk", value: formatBytes(vm.disk.max) },
  ];

  const details: HeadDetail[] = [
    { label: "VMID", value: String(vm.vmid) },
    { label: "Node", value: vm.node },
    { label: "Uptime", value: running ? uptimeWords(vm.uptimeSec) : "-" },
    { label: "Lock", value: vm.lock ?? "none" },
  ];
  return { sentence, facts, details };
}

/** The node's brief: its state and what runs on it, from the inventory. */
export function nodeBrief(node: InventoryNode, vms: readonly InventoryVm[]): Brief {
  const here = vms.filter((v) => v.node === node.name);
  const up = here.filter((v) => v.status === "running").length;
  const state =
    node.status === "online" ? "Online" : node.status === "offline" ? "Offline" : "State unknown";
  const sentence =
    here.length === 0
      ? `${state}. No VMs are listed on it.`
      : `${state}. ${plural(here.length, "VM")} ${here.length === 1 ? "is" : "are"} listed on it, ${up} running.`;
  return {
    sentence,
    facts: [
      { label: "VMs", value: String(here.length) },
      { label: "Running", value: String(up) },
      { label: "Not running", value: String(here.length - up) },
    ],
    details: [{ label: "Node id", value: node.id }],
  };
}

/** The stack's brief: where it runs and how many of its containers are up. */
export function stackBrief(
  host: Pick<RuntimeHostState, "name" | "stacks" | "reachable">,
  detail: Pick<StackDetail, "name" | "workloads">,
  vm: { name: string } | null,
): Brief {
  const summary = host.stacks.find((s) => s.name === detail.name);
  const total = summary?.workloads ?? detail.workloads.length;
  const running = summary?.running ?? 0;
  const unhealthy = summary?.unhealthy ?? 0;
  const where = vm ? `${host.name} (VM ${vm.name})` : host.name;
  const sentence = !host.reachable
    ? `Runs on ${where}, which is not answering.`
    : total === 0
      ? `Runs on ${where}. It has no containers.`
      : running === total
        ? `Runs on ${where}. All ${plural(total, "container")} ${total === 1 ? "is" : "are"} running.`
        : `Runs on ${where}. ${running} of ${plural(total, "container")} running.`;
  return {
    sentence,
    facts: [
      {
        label: "Running",
        value: `${running} of ${total}`,
        bar: { value: running, max: total, warn: total > 0 && running < total },
      },
      { label: "Host", value: host.name },
      { label: "Unhealthy", value: unhealthy === 0 ? "none" : String(unhealthy) },
    ],
    details: [{ label: "Stack", value: `${host.name}/${detail.name}` }],
  };
}

/** The service's brief: where it runs, what the catalog expects of its backup, its coverage gaps. */
export function serviceBrief(
  entry: Pick<CatalogEntryView, "name" | "displayName" | "placement" | "backup" | "dependsOn">,
  opts: { gaps: number; vm: { name: string } | null },
): Brief {
  const placed = placementText(entry.placement);
  const sentence = !entry.placement
    ? "Not placed on any stack, host or VM yet."
    : `Runs as ${placed}.${
        entry.dependsOn.length > 0
          ? ` Depends on ${plural(entry.dependsOn.length, "service")}.`
          : ""
      }`;
  const backup = entry.backup
    ? entry.backup.expected === "none"
      ? "not needed"
      : "expected"
    : "not declared";
  return {
    sentence,
    facts: [
      { label: "Runs on", value: opts.vm?.name ?? placed },
      { label: "Backup", value: backup },
      { label: "Coverage", value: opts.gaps === 0 ? "no gaps" : plural(opts.gaps, "gap") },
    ],
    details: [
      { label: "Name", value: entry.name },
      ...(entry.displayName ? [{ label: "Display name", value: entry.displayName }] : []),
    ],
  };
}

const CAPACITY_WORDS = {
  ok: "has room",
  filling: "is filling",
  full: "is full",
  unknown: "has no capacity reading",
} as const;

/** The share's brief: its protocols, how full it is, and its mounts. */
export function shareBrief(detail: Pick<ShareDetail, "share" | "forecast">): Brief {
  const s = detail.share;
  const total = s.quotaBytes ?? detail.forecast.points.at(-1)?.totalBytes ?? null;
  const used = s.usedBytes;
  const protocols = s.protocols.length > 0 ? s.protocols.join(" and ") : "no protocol";
  const sentence = `A ${protocols} share on ${s.instance}; it ${CAPACITY_WORDS[s.capacity]}.`;
  return {
    sentence,
    facts: [
      used !== null && total !== null && total > 0
        ? {
            label: "Used",
            value: `${formatBytes(used)} of ${formatBytes(total)}`,
            bar: { value: used, max: total, warn: pct(used, total) >= WARN_AT },
          }
        : { label: "Used", value: used === null ? "not reported" : formatBytes(used) },
      { label: "Volume", value: s.volume?.name ?? "none" },
      { label: "Mounts", value: String(s.mounts.length) },
    ],
    details: [
      { label: "Share", value: s.key },
      ...(s.fillDate ? [{ label: "Forecast full", value: s.fillDate }] : []),
    ],
  };
}

const ENGINE_STATE_WORDS = {
  reachable: "answering",
  slow: "answering slowly",
  unreachable: "not answering",
  "not-searched": "not searched yet",
} as const;

/** The context engine's brief: its adapter and state, and how much it was cited this week. */
export function engineBrief(detail: Pick<EngineDetail, "engine" | "runsOn" | "latency">): Brief {
  const e = detail.engine;
  return {
    sentence: `A ${e.personal ? "personal " : ""}${e.kind} context engine on the ${e.adapter} adapter, ${ENGINE_STATE_WORDS[e.state]}.`,
    facts: [
      { label: "Adapter", value: e.adapter },
      {
        label: "Median search",
        value: detail.latency.medianMs === null ? "none yet" : `${detail.latency.medianMs} ms`,
      },
      {
        label: "Cited, 7 days",
        value: String(e.citations.count),
        note: `in ${plural(e.citations.answersCiting, "answer")}`,
      },
    ],
    details: [
      { label: "Engine", value: e.name },
      ...(detail.runsOn ? [{ label: "Runs on", value: detail.runsOn }] : []),
    ],
  };
}

/** The discovered device's brief: its state, who saw it and where it is. */
export function deviceBrief(device: DeviceView): Brief {
  const sources = plural(device.sources.length, "discovery source");
  const adopted = device.catalogName ? ` It is adopted as ${device.catalogName}.` : "";
  return {
    sentence: `A discovered device, ${device.state}, seen by ${sources}.${adopted}`,
    facts: [
      { label: "Address", value: device.ip ?? device.mac ?? "none seen" },
      { label: "Vendor", value: device.vendor ?? "unknown" },
      {
        label: "Open ports",
        value: device.ports === null ? "not scanned" : String(device.ports.length),
      },
    ],
    details: [
      { label: "Key", value: device.key },
      ...(device.mac ? [{ label: "MAC", value: device.mac }] : []),
      ...(device.hostname ? [{ label: "Hostname", value: device.hostname }] : []),
    ],
  };
}
