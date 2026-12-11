import type { Inventory } from "~/lib/api";

const GiB = 1024 ** 3;

export function formatBytes(bytes: number): string {
  if (bytes >= GiB) return `${(bytes / GiB).toFixed(1)} GiB`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MiB`;
  return `${Math.round(bytes / 1024)} KiB`;
}

/** A VM's CPU as text: use against its cores while running, else the core count. */
export function cpuText(vm: Inventory["vms"][number]): string {
  const cores = `${vm.cpu.count} ${vm.cpu.count === 1 ? "core" : "cores"}`;
  return vm.status === "running"
    ? `${((vm.cpu.used * 100) / Math.max(1, vm.cpu.count)).toFixed(1)}% of ${cores}`
    : cores;
}
