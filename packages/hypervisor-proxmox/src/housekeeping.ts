// Proxmox host-housekeeping adapter (ADR-0093, spec 110): pending package updates, physical disk
// health and firewall state, read through the configured Proxmox connection. The one write is the
// refresh of the package lists (`POST /nodes/{node}/apt/update`), which installs nothing.
//
// Wearout: Proxmox reports `wearout` as the percent of life REMAINING (it is `100 - used` for NVMe
// and SAS text output, and the normalised SMART value for ATA SSDs), `"N/A"` when it has none. The
// port carries percent USED, so the adapter converts (see specs/110-host-housekeeping/research.md).
import {
  type DiskKind,
  type HostHousekeepingPort,
  type HousekeepingCapabilities,
  type HousekeepingDisk,
  type HousekeepingFirewall,
  isPortError,
  type PendingUpdate,
  type PendingUpdates,
  PortError,
  type SmartState,
  type TaskRef,
  type TaskState,
} from "@infra-plane/core";
import type { PveClient } from "./client.js";
import { taskStatus } from "./tasks.js";

export interface ProxmoxHousekeepingOptions {
  /** The instance name (no `/`); default `proxmox`. */
  readonly instance?: string;
  readonly client: PveClient;
  readonly clock?: () => Date;
}

const NODE_NAME = /^[A-Za-z0-9][A-Za-z0-9-]{0,62}$/;
const SECURITY = /security/i;

const CAPABILITIES: HousekeepingCapabilities = {
  updates: true,
  disks: true,
  firewall: true,
  refreshUpdates: true,
};

interface AptRow {
  Package?: unknown;
  OldVersion?: unknown;
  Version?: unknown;
  Origin?: unknown;
  Section?: unknown;
}

interface DiskRow {
  devpath?: unknown;
  model?: unknown;
  size?: unknown;
  type?: unknown;
  health?: unknown;
  wearout?: unknown;
}

const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

/** The SMART state a Proxmox `health` text means. */
export const smartStateOf = (health: unknown): SmartState => {
  if (typeof health !== "string") return "unknown";
  const h = health.trim().toUpperCase();
  if (h === "PASSED" || h === "OK") return "passed";
  if (h.startsWith("FAIL")) return "failed";
  return "unknown";
};

/** Percent used from Proxmox's percent remaining; null for `N/A` or anything not a number. */
export const wearoutUsedPct = (wearout: unknown): number | null => {
  const n = typeof wearout === "number" ? wearout : Number.NaN;
  if (!Number.isFinite(n)) return null;
  return Math.min(100, Math.max(0, Math.round((100 - n) * 10) / 10));
};

const diskKind = (t: unknown): DiskKind =>
  t === "ssd" || t === "nvme" || t === "hdd" || t === "usb" ? t : "unknown";

export const createProxmoxHousekeeping = (
  opts: ProxmoxHousekeepingOptions,
): HostHousekeepingPort => {
  const { client } = opts;
  const clock = opts.clock ?? (() => new Date());

  const live = (deadline: Date): void => {
    if (deadline.getTime() <= clock().getTime()) {
      throw new PortError("Unreachable", "the read deadline has passed");
    }
  };

  const nodePath = (node: string): string => {
    if (!NODE_NAME.test(node)) throw new PortError("NotFound", `no such node: ${node}`);
    return `/nodes/${encodeURIComponent(node)}`;
  };

  /** A node the host does not know answers a 500 "hostname lookup"; that is NotFound. */
  const read = async (node: string, call: () => Promise<unknown>): Promise<unknown> => {
    try {
      return await call();
    } catch (e) {
      if (isPortError(e, "Unreachable") && /hostname lookup/i.test(e.message)) {
        throw new PortError("NotFound", `no such node: ${node}`);
      }
      throw e;
    }
  };

  const smartHealth = async (node: string, devpath: string): Promise<SmartState> => {
    try {
      const data = (await client.get(`${nodePath(node)}/disks/smart`, { disk: devpath })) as {
        health?: unknown;
      } | null;
      return smartStateOf(data?.health);
    } catch {
      return "unknown";
    }
  };

  return {
    instance: opts.instance ?? "proxmox",
    kind: "proxmox",
    capabilities: () => CAPABILITIES,

    async listNodes(deadline) {
      live(deadline);
      const rows = ((await client.get("/nodes")) ?? []) as { node?: unknown }[];
      return rows.flatMap((r) => (typeof r.node === "string" ? [r.node] : []));
    },

    async pendingUpdates(node, deadline): Promise<PendingUpdates> {
      live(deadline);
      const path = `${nodePath(node)}/apt/update`;
      let raw: unknown;
      try {
        raw = await read(node, () => client.get(path));
      } catch (e) {
        // Proxmox checks Sys.Modify for this read, not only for the refresh. Name the right so the
        // reader knows what to grant; a failed sign-in (401) is not a missing right.
        if (isPortError(e, "Forbidden") && e.message !== "authentication failed") {
          throw new PortError(
            "Forbidden",
            `the token lacks Sys.Modify on ${nodePath(node)}, which the pending updates list needs`,
            { cause: e },
          );
        }
        throw e;
      }
      const rows = (raw ?? []) as AptRow[];
      const packages: PendingUpdate[] = rows.flatMap((r) => {
        const name = str(r.Package);
        const newVersion = str(r.Version);
        if (name === null || newVersion === null) return [];
        return [
          {
            name,
            currentVersion: str(r.OldVersion),
            newVersion,
            security: SECURITY.test(str(r.Origin) ?? "") || SECURITY.test(str(r.Section) ?? ""),
          },
        ];
      });
      packages.sort((a, b) => a.name.localeCompare(b.name));
      return { packages, at: clock() };
    },

    async disks(node, deadline): Promise<HousekeepingDisk[]> {
      live(deadline);
      const path = `${nodePath(node)}/disks/list`;
      const rows = ((await read(node, () => client.get(path))) ?? []) as DiskRow[];
      const out: HousekeepingDisk[] = [];
      for (const r of rows) {
        const device = str(r.devpath);
        if (device === null) continue;
        let smart = smartStateOf(r.health);
        if (smart === "unknown") smart = await smartHealth(node, device);
        out.push({
          device,
          model: str(r.model),
          kind: diskKind(r.type),
          sizeBytes: typeof r.size === "number" && r.size >= 0 ? r.size : null,
          smart,
          wearoutPct: wearoutUsedPct(r.wearout),
          at: clock(),
        });
      }
      return out.sort((a, b) => a.device.localeCompare(b.device));
    },

    async firewall(node, deadline): Promise<HousekeepingFirewall> {
      live(deadline);
      const nodeOpts = (await read(node, () =>
        client.get(`${nodePath(node)}/firewall/options`),
      )) as { enable?: unknown } | null;
      const switchOf = (v: { enable?: unknown } | null): boolean | null =>
        v === null || v.enable === undefined ? null : v.enable === 1 || v.enable === true;
      let cluster: boolean | null = null;
      try {
        // A missing cluster option set is the default: the datacenter firewall is off.
        const c = (await client.get("/cluster/firewall/options")) as { enable?: unknown } | null;
        cluster = c === null || c.enable === undefined ? false : switchOf(c);
      } catch (e) {
        if (!isPortError(e, "Forbidden") && !isPortError(e, "NotFound")) throw e;
      }
      // The node switch defaults to on when the node sets none.
      const nodeSwitch =
        nodeOpts === null || nodeOpts.enable === undefined ? true : switchOf(nodeOpts);
      return { cluster, node: nodeSwitch, at: clock() };
    },

    async refreshUpdates(node): Promise<TaskRef> {
      const upid = await read(node, () => client.post(`${nodePath(node)}/apt/update`));
      if (typeof upid !== "string" || upid === "") {
        throw new PortError("Unreachable", "the hypervisor did not return a task");
      }
      return upid;
    },

    taskStatus: (task): Promise<TaskState> => taskStatus(client, task),
  };
};
