import type { HypervisorAction, PrecheckResult, TaskRef, Vm, VmRef } from "@infra-plane/core";
import { precheckBackup } from "./backups.js";
import type { PveClient } from "./client.js";
import { listSnapshots, snapshotNameProblem, vmPath } from "./snapshots.js";

const upid = async (p: Promise<unknown>): Promise<TaskRef> => String(await p);

export const start = (client: PveClient, ref: VmRef): Promise<TaskRef> =>
  upid(client.post(`${vmPath(ref)}/status/start`));

/** Always graceful: forceStop=0 (FR-015). */
export const shutdown = (
  client: PveClient,
  ref: VmRef,
  opts: { timeoutSec?: number },
): Promise<TaskRef> =>
  upid(
    client.post(`${vmPath(ref)}/status/shutdown`, {
      forceStop: 0,
      ...(opts.timeoutSec !== undefined ? { timeout: opts.timeoutSec } : {}),
    }),
  );

export const reboot = (
  client: PveClient,
  ref: VmRef,
  opts: { timeoutSec?: number },
): Promise<TaskRef> =>
  upid(
    client.post(
      `${vmPath(ref)}/status/reboot`,
      opts.timeoutSec !== undefined ? { timeout: opts.timeoutSec } : {},
    ),
  );

const MEMORY_BLOCKERS = /^(amd-sev|intel-tdx|virtiofs\d*)$/;

const no = (reason: string): PrecheckResult => ({ ok: false, reason });

/** `current` is a fresh read of the VM; it throws NotFound for a missing VM. */
export const precheck = async (
  client: PveClient,
  ref: VmRef,
  action: HypervisorAction,
  current: Vm,
  fleecingStorage?: string,
): Promise<PrecheckResult> => {
  if (current.lock !== null) return no(`VM is locked (${current.lock})`);
  switch (action.kind) {
    case "vm.start":
      return current.status === "running" ? no("VM is already running") : { ok: true };
    case "vm.shutdown":
    case "vm.reboot":
      return current.status === "stopped" ? no("VM is not running") : { ok: true };
    case "snapshot.create": {
      const problem = snapshotNameProblem(action.name);
      if (problem !== null) return no(problem);
      if ((await listSnapshots(client, ref)).some((s) => s.name === action.name)) {
        return no(`snapshot "${action.name}" already exists`);
      }
      const feature = (await client.get(`${vmPath(ref)}/feature`, { feature: "snapshot" })) as {
        hasFeature?: number | boolean;
      } | null;
      if (!(feature?.hasFeature === 1 || feature?.hasFeature === true)) {
        return no("storage does not support snapshots");
      }
      if (action.includeMemory) {
        if (current.status !== "running") return no("a memory snapshot needs a running VM");
        const config = (await client.get(`${vmPath(ref)}/config`)) as Record<string, unknown>;
        const blocker = Object.keys(config ?? {}).find((k) => MEMORY_BLOCKERS.test(k));
        if (blocker !== undefined) {
          return no(`VM configuration (${blocker}) does not allow a memory snapshot`);
        }
      }
      return { ok: true };
    }
    case "snapshot.rollback":
      return (await listSnapshots(client, ref)).some((s) => s.name === action.name)
        ? { ok: true }
        : no(`snapshot "${action.name}" does not exist`);
    case "snapshot.delete":
      if (action.name === "current") return no("current is not a snapshot");
      return (await listSnapshots(client, ref)).some((s) => s.name === action.name)
        ? { ok: true }
        : no(`snapshot "${action.name}" does not exist`);
    case "vm.backup":
      return precheckBackup(client, ref, action.storage, fleecingStorage);
  }
};
