// The demo's fake discovery instance and source of truth (spec 129 R9). Documentation-range addresses
// and locally administered MACs only. The demo hypervisor's VM 9001 has the NIC 02:00:00:00:23:29, so
// the sighting below that matches it is known by construction and never raises an item.
import {
  createFakeDiscovery,
  createFakeSourceOfTruth,
  type FakeDiscovery,
  type FakeSourceOfTruth,
} from "./fake.js";

export const DEMO_SUBNET = "198.51.100.0/24";

export interface DemoDiscovery {
  readonly discovery: FakeDiscovery;
  readonly sourceOfTruth: FakeSourceOfTruth;
}

export const createDemoDiscovery = (opts: { readonly clock?: () => Date } = {}): DemoDiscovery => {
  const clock = opts.clock ?? (() => new Date());
  const discovery = createFakeDiscovery({
    instance: "demo-lan",
    clock,
    allow: [DEMO_SUBNET],
    devices: [
      {
        mac: "02:00:00:00:a0:01",
        ip: "198.51.100.21",
        hostname: "label-printer-example",
        vendor: "Example Printers",
      },
      {
        mac: "02:00:00:00:a0:02",
        ip: "198.51.100.22",
        hostname: "door-camera-example",
        vendor: "Example Optics",
      },
      {
        mac: "02:00:00:00:a0:03",
        ip: "198.51.100.23",
        hostname: "garage-sensor-example",
        vendor: "Example Sensors",
        ports: [80],
      },
      // Matches the NIC of the demo hypervisor's VM 9001: known by construction.
      { mac: "02:00:00:00:23:29", ip: "198.51.100.101", hostname: null, vendor: null },
      // The source of truth lists this one, so it never raises an item.
      {
        mac: "02:00:00:00:a0:05",
        ip: "198.51.100.5",
        hostname: "core-switch-example",
        vendor: "Example Networks",
      },
      // Only a scan sees this one.
      {
        mac: "02:00:00:00:a0:04",
        ip: "198.51.100.24",
        hostname: "media-box-example",
        vendor: "Example Media",
        ports: [22, 443],
        scanOnly: true,
      },
    ],
  });
  const sourceOfTruth = createFakeSourceOfTruth({
    instance: "demo-netbox",
    inventory: {
      devices: [
        {
          name: "core-switch-example",
          macs: ["02:00:00:00:a0:05"],
          ips: ["198.51.100.5"],
          role: "switch",
          site: "example-site",
          ref: "demo-1",
        },
      ],
      prefixes: [{ cidr: DEMO_SUBNET, description: "demo LAN" }],
    },
  });
  return { discovery, sourceOfTruth };
};
