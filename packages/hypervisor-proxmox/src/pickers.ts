// Templates, storages and bridges (spec 076, ADR-0064). Read only.
//
// Templates are the `qemu` entries of the cluster resource list with `template: 1`. Lineage
// (research R5): a linked clone's disk names its base volume (`...base-<template vmid>-disk-N/...`),
// so the clones of a template are found by reading each non-template VM's config. A full clone
// keeps no reference, so lineage covers linked clones only; `clones` is null when no config could
// be read at all.
import type { HvBridge, HvStorage, HvTemplate } from "@infra-plane/core";
import { isPortError } from "@infra-plane/core";
import type { PveClient } from "./client.js";

interface ResourceRow {
  type?: string;
  vmid: number;
  name?: string;
  node: string;
  template?: number;
}
interface NodeRow {
  node: string;
  status?: string;
}
interface StorageRow {
  storage: string;
  content?: string;
  active?: number | boolean;
  enabled?: number | boolean;
}
interface NetworkRow {
  iface: string;
  type?: string;
}

const on = (v: number | boolean | undefined): boolean => v !== 0 && v !== false;
const DISK_KEY = /^(?:scsi|virtio|sata|ide|efidisk|tpmstate)\d+$/;
const BASE_VOLUME = /base-(\d+)-disk-/;
/** At most this many config reads run at once. */
const READ_PARALLEL = 8;

const onlineNodes = async (client: PveClient): Promise<string[]> => {
  const rows = ((await client.get("/nodes")) ?? []) as NodeRow[];
  return rows.filter((n) => n.status === undefined || n.status === "online").map((n) => n.node);
};

/** The base template vmid a config's disks name, or null. */
export const baseOf = (config: Record<string, unknown>, ownVmid: number): number | null => {
  for (const [key, raw] of Object.entries(config)) {
    if (!DISK_KEY.test(key) || typeof raw !== "string") continue;
    const volume = raw.split(",")[0] ?? "";
    const m = BASE_VOLUME.exec(volume);
    const base = m ? Number(m[1]) : Number.NaN;
    // A template's own disk is `base-<its vmid>-disk-N` with nothing after it; a clone's has `/`.
    if (Number.isInteger(base) && base !== ownVmid && volume.includes("/")) return base;
  }
  return null;
};

export const listTemplates = async (client: PveClient): Promise<HvTemplate[]> => {
  const rows = ((await client.get("/cluster/resources", { type: "vm" })) ?? []) as ResourceRow[];
  const qemu = rows.filter((r) => r.type === "qemu");
  const templates = qemu.filter((r) => r.template === 1);
  if (templates.length === 0) return [];
  const clones = new Map<number, number[]>(templates.map((t) => [t.vmid, []]));
  const guests = qemu.filter((r) => r.template !== 1);
  let read = 0;
  for (let i = 0; i < guests.length; i += READ_PARALLEL) {
    const batch = guests.slice(i, i + READ_PARALLEL);
    const configs = await Promise.all(
      batch.map(async (g) => {
        try {
          const cfg = await client.get(
            `/nodes/${encodeURIComponent(g.node)}/qemu/${g.vmid}/config`,
          );
          read += 1;
          return { g, cfg: (cfg ?? {}) as Record<string, unknown> };
        } catch (err) {
          if (isPortError(err, "Forbidden") || isPortError(err, "NotFound")) return null;
          throw err;
        }
      }),
    );
    for (const c of configs) {
      if (!c) continue;
      const base = baseOf(c.cfg, c.g.vmid);
      if (base !== null) clones.get(base)?.push(c.g.vmid);
    }
  }
  const known = guests.length === 0 || read > 0;
  return templates
    .map(
      (t): HvTemplate => ({
        node: t.node,
        vmid: t.vmid,
        name: t.name ?? `template-${t.vmid}`,
        clones: known ? (clones.get(t.vmid) ?? []).sort((a, b) => a - b) : null,
      }),
    )
    .sort((a, b) => a.vmid - b.vmid);
};

const perNode = async <T>(
  client: PveClient,
  read: (node: string) => Promise<T[]>,
): Promise<T[]> => {
  const out: T[] = [];
  for (const node of await onlineNodes(client)) {
    try {
      out.push(...(await read(node)));
    } catch (err) {
      // A node the token may not read adds nothing; any other failure is the caller's.
      if (!isPortError(err, "Forbidden") && !isPortError(err, "NotFound")) throw err;
    }
  }
  return out;
};

/** Storages that are enabled and active, with their content kinds. */
export const listStorages = (client: PveClient): Promise<HvStorage[]> =>
  perNode(client, async (node) => {
    const rows = ((await client.get(`/nodes/${encodeURIComponent(node)}/storage`)) ??
      []) as StorageRow[];
    return rows
      .filter((s) => on(s.enabled) && on(s.active))
      .map((s) => ({
        node,
        id: s.storage,
        content: (s.content ?? "").split(",").filter((c) => c !== ""),
      }));
  });

/** Linux and Open vSwitch bridges. */
export const listBridges = (client: PveClient): Promise<HvBridge[]> =>
  perNode(client, async (node) => {
    const rows = ((await client.get(`/nodes/${encodeURIComponent(node)}/network`, {
      type: "any_bridge",
    })) ?? []) as NetworkRow[];
    return rows.map((n) => ({ node, name: n.iface }));
  });
