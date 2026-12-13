// Addresses and wording for network discovery (spec 129): the device page and the Unadopted group.
import type { DeviceView } from "@infra-plane/contracts";

export const DEVICES_ADDRESS = "/estate/devices";
export const deviceAddress = (key: string): string =>
  `${DEVICES_ADDRESS}/${encodeURIComponent(key)}`;

/** The label a device goes by: its name, hostname, address, MAC, else its key. */
export const deviceLabel = (
  d: Pick<DeviceView, "name" | "hostname" | "ip" | "mac" | "key">,
): string => d.name ?? d.hostname ?? d.ip ?? d.mac ?? d.key;

/** A catalog name from a hostname: lowercase letters, digits and dashes; "" when nothing is left. */
export function slugOf(text: string | null | undefined): string {
  return (text ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63);
}

/** One line of what is known about where a device was seen, for the Inbox evidence. */
export const sourcesText = (sources: readonly string[]): string =>
  sources.length === 0 ? "no source" : sources.join(", ");
