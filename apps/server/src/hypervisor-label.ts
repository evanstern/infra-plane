import type { Config } from "./config.js";

/** The hypervisor product the Inbox Quiet panel names, from the configured adapter kind. */
export const hypervisorLabel = (config: Pick<Config, "hypervisor">): string =>
  config.hypervisor.kind === "proxmox" ? "Proxmox" : "Demo hypervisor";
