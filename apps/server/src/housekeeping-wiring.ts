// Host-housekeeping wiring (spec 110, ADR-0093): builds the housekeeping port the configuration
// names and the service over it. `proxmox` reuses the hypervisor's connection (IP_PVE_*) and takes
// no credential of its own; `fake` serves the demo. Unset builds nothing and the feature is absent
// everywhere (the route answers 404, the operation is left out of every tool set).
import { readFileSync } from "node:fs";
import {
  createHousekeepingService,
  type HostHousekeepingPort,
  type HousekeepingService,
} from "@infra-plane/core";
import { createFakeHousekeeping } from "@infra-plane/hypervisor-fake";
import { createProxmoxHousekeeping, createPveClient } from "@infra-plane/hypervisor-proxmox";
import type { Config } from "./config.js";

export interface BuiltHousekeeping {
  readonly service: HousekeepingService;
  readonly port: HostHousekeepingPort;
}

export interface HousekeepingWiringOptions {
  readonly clock: () => Date;
  /** The health poll interval; the checks are read on it. */
  readonly intervalMs?: number;
}

/** The housekeeping service for the configuration, or null when `IP_HOUSEKEEPING` is unset. */
export const buildHousekeeping = (
  config: Config,
  options: HousekeepingWiringOptions,
): BuiltHousekeeping | null => {
  const hk = config.housekeeping;
  if (hk === null) return null;
  let port: HostHousekeepingPort;
  if (hk.source === "fake") {
    port = createFakeHousekeeping({ clock: options.clock, instance: "demo" });
  } else {
    const pve = config.hypervisor;
    if (pve.kind !== "proxmox") {
      throw new Error(
        "IP_HOUSEKEEPING=proxmox needs IP_HYPERVISOR=proxmox; see docs/host-housekeeping.md",
      );
    }
    port = createProxmoxHousekeeping({
      instance: "proxmox",
      client: createPveClient({
        baseUrl: pve.url,
        tokenId: pve.tokenId,
        tokenSecret: pve.tokenSecret,
        insecureTls: pve.insecureTls,
        ...(pve.caFile !== undefined ? { ca: readFileSync(pve.caFile, "utf8") } : {}),
      }),
      clock: options.clock,
    });
  }
  const service = createHousekeepingService({
    clock: options.clock,
    instances: [port],
    wearoutPct: hk.wearoutPct,
    securityGraceDays: hk.securityGraceDays,
    ...(options.intervalMs !== undefined ? { intervalMs: options.intervalMs } : {}),
  });
  return { service, port };
};
