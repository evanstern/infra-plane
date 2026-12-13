// Discovery operation (spec 129, ADR-0120): list_discovered_devices reads the devices network
// discovery found: unknown, adopted and ignored, with the sources that saw them. Read only. To adopt
// or ignore one, or to scan a subnet, propose plan_change with device.adopt, device.ignore or
// network.scan; an operator approves (a scan only an operator applies). Without IP_DISCOVERY_FILE it
// is left out of every tool set.
import { DEVICE_STATES, type DeviceListView } from "@infra-plane/contracts";
import { z } from "zod";
import { GateError } from "../../domain/plan.js";
import { defineOperation } from "./registry.js";
import { refusalOf } from "./types.js";

export const listDiscoveredDevices = defineOperation({
  id: "list_discovered_devices",
  description:
    "Lists the devices network discovery found that no known entity accounts for, and those an " +
    "operator adopted or ignored: for each its key, state (unknown, adopted or ignored), MAC, address, " +
    "hostname, vendor, open ports a scan saw, the discovery sources that saw it, first and last seen, " +
    "and for an ignored one the reason. `state` limits the list. To adopt or ignore a device, or to " +
    "scan a subnet on the allow list, propose plan_change with device.adopt, device.ignore or " +
    "network.scan; an operator approves it.",
  input: z.object({
    state: z.enum(DEVICE_STATES).optional().describe("Only devices in this state."),
  }),
  effect: "read",
  requires: { port: "discovery", feature: "configured" },
  hints: { readOnly: true, destructive: false, idempotent: true },
  audit: { target: (a) => ({ state: a.state ?? null }) },
  evidence: { target: () => "discovered devices" },
  run: async ({ services }, a): Promise<DeviceListView> => {
    const d = services.discovery;
    if (!d) throw refusalOf(new GateError("unsupported", "Network discovery is not configured."));
    return { configured: true, devices: await d.devices(a.state ? { state: a.state } : undefined) };
  },
});
