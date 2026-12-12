import { PortError, type Snapshot, type TaskRef, type VmRef } from "@infra-plane/core";
import type { PveClient } from "./client.js";

export const SNAPSHOT_NAME_RULE = /^[a-z][a-z0-9_-]+$/i;
export const SNAPSHOT_NAME_MAX = 40;

export const snapshotNameProblem = (name: string): string | null =>
  name.length > SNAPSHOT_NAME_MAX || !SNAPSHOT_NAME_RULE.test(name)
    ? `snapshot name must match [a-z][a-z0-9_-]+ and be at most ${SNAPSHOT_NAME_MAX} characters`
    : null;

export const vmPath = (ref: VmRef): string =>
  `/nodes/${encodeURIComponent(ref.node)}/qemu/${ref.vmid}`;

interface RawSnapshot {
  name: string;
  snaptime?: number;
  description?: string;
  vmstate?: number | boolean;
  parent?: string;
}

export const listSnapshots = async (client: PveClient, ref: VmRef): Promise<Snapshot[]> => {
  const rows = ((await client.get(`${vmPath(ref)}/snapshot`)) ?? []) as RawSnapshot[];
  return rows
    .filter((s) => s.name !== "current")
    .map((s) => ({
      name: s.name,
      takenAt: new Date((s.snaptime ?? 0) * 1000),
      description: (s.description ?? "").trim(),
      includesMemory: s.vmstate === 1 || s.vmstate === true,
      parent: s.parent ?? null,
    }));
};

export const createSnapshot = async (
  client: PveClient,
  ref: VmRef,
  opts: { name: string; description: string; includeMemory: boolean },
): Promise<TaskRef> => {
  const problem = snapshotNameProblem(opts.name);
  if (problem !== null) throw new PortError("Invalid", problem);
  const upid = await client.post(`${vmPath(ref)}/snapshot`, {
    snapname: opts.name,
    description: opts.description,
    vmstate: opts.includeMemory ? 1 : 0,
  });
  return String(upid);
};

export const rollback = async (
  client: PveClient,
  ref: VmRef,
  opts: { name: string },
): Promise<TaskRef> =>
  String(
    await client.post(`${vmPath(ref)}/snapshot/${encodeURIComponent(opts.name)}/rollback`, {
      start: 0,
    }),
  );

/** DELETE on the snapshot's own path; the hypervisor answers with the task's id. */
export const deleteSnapshot = async (
  client: PveClient,
  ref: VmRef,
  opts: { name: string },
): Promise<TaskRef> => {
  // "current" is the hypervisor's own pseudo-entry; deleting it is never what a caller means.
  if (opts.name === "current") throw new PortError("Invalid", "current is not a snapshot");
  const problem = snapshotNameProblem(opts.name);
  if (problem !== null) throw new PortError("Invalid", problem);
  return String(await client.delete(`${vmPath(ref)}/snapshot/${encodeURIComponent(opts.name)}`));
};
