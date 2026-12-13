// Guest network interfaces on Proxmox VE (spec 129 R2, ADR-0120). Read only. The MACs come from each
// QEMU VM's `netN` config line (`model=MAC,bridge=...`); the addresses from the guest agent's
// `network-get-interfaces` where the agent answers (a VM that is stopped, or has no agent, reports no
// addresses). Needs VM.Audit on the guests, and VM.Monitor for the agent call.
import { type GuestNic, normalizeMac } from "@infra-plane/core";
import type { PveClient } from "./client.js";

interface GuestRow {
  type?: string;
  vmid?: number;
  node?: string;
  template?: number;
  status?: string;
}

interface AgentInterface {
  "hardware-address"?: string;
  "ip-addresses"?: { "ip-address"?: string; "ip-address-type"?: string }[];
}

/** The MAC in a `net0` value such as `virtio=02:00:00:00:00:01,bridge=vmbr0`. */
const macOfNetLine = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  for (const part of value.split(",")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const mac = normalizeMac(part.slice(eq + 1));
    if (mac !== null) return mac;
  }
  return null;
};

const isLoopbackOrLinkLocal = (ip: string): boolean =>
  ip.startsWith("127.") || ip === "::1" || ip.toLowerCase().startsWith("fe80:");

export const guestNics = async (client: PveClient): Promise<GuestNic[]> => {
  const rows = ((await client.get("/cluster/resources", { type: "vm" })) ?? []) as GuestRow[];
  const out: GuestNic[] = [];
  for (const g of rows) {
    if (g.type !== "qemu" || g.vmid === undefined || g.node === undefined || g.template === 1)
      continue;
    const base = `/nodes/${encodeURIComponent(g.node)}/qemu/${g.vmid}`;
    const config = (await client.get(`${base}/config`)) as Record<string, unknown> | null;
    if (!config) continue;
    const macs = Object.entries(config)
      .filter(([k]) => /^net\d+$/.test(k))
      .map(([, v]) => macOfNetLine(v))
      .filter((m): m is string => m !== null);
    if (macs.length === 0) continue;
    const ipsByMac = new Map<string, string[]>();
    if (g.status === "running") {
      try {
        const answer = (await client.get(`${base}/agent/network-get-interfaces`)) as {
          result?: AgentInterface[];
        } | null;
        for (const iface of answer?.result ?? []) {
          const mac = normalizeMac(iface["hardware-address"]);
          if (mac === null) continue;
          const ips = (iface["ip-addresses"] ?? [])
            .map((a) => a["ip-address"])
            .filter((ip): ip is string => typeof ip === "string" && !isLoopbackOrLinkLocal(ip));
          ipsByMac.set(mac, ips);
        }
      } catch {
        // No agent, or it did not answer: the NIC is still known by its MAC.
      }
    }
    for (const mac of macs)
      out.push({ node: g.node, vmid: g.vmid, mac, ips: ipsByMac.get(mac) ?? [] });
  }
  return out.sort((a, b) => a.vmid - b.vmid || (a.mac < b.mac ? -1 : 1));
};
