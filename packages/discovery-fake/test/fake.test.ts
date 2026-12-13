// Spec 129: the fake discovery instance and source of truth, against the shared contract suites.
import { discoveryContract, sourceOfTruthContract } from "@infra-plane/core/test/contract";
import { describe, expect, it } from "vitest";
import {
  createDemoDiscovery,
  createFakeDiscovery,
  DEMO_SUBNET,
  startDiscoveryControl,
} from "../src/index.js";

discoveryContract("fake", async () => {
  const demo = createDemoDiscovery();
  return {
    port: demo.discovery,
    scan: { subnet: DEMO_SUBNET, probes: ["ping"] },
    refusedSubnet: "203.0.113.0/24",
    mac: "02:00:00:00:a0:01",
    unreachable: () => {
      const f = createFakeDiscovery({ devices: [] });
      f.setUnreachable(true);
      return f;
    },
    cleanup: async () => undefined,
  };
});

sourceOfTruthContract("fake", async () => {
  const demo = createDemoDiscovery();
  return {
    port: demo.sourceOfTruth,
    device: { name: "core-switch-example", mac: "02:00:00:00:a0:05", ip: "198.51.100.5" },
    unreachable: () => {
      const s = createDemoDiscovery().sourceOfTruth;
      s.setUnreachable(true);
      return s;
    },
    cleanup: async () => undefined,
  };
});

describe("fake discovery", () => {
  it("shows scan-only devices to a scan and not to a passive read", async () => {
    const { discovery } = createDemoDiscovery();
    const later = new Date(Date.now() + 5000);
    expect((await discovery.observe(later)).map((s) => s.ip)).not.toContain("198.51.100.24");
    expect((await discovery.scan(DEMO_SUBNET, ["ping"], later)).map((s) => s.ip)).toContain(
      "198.51.100.24",
    );
  });

  it("changes a device's ports through the control port", async () => {
    const demo = createDemoDiscovery();
    const control = await startDiscoveryControl(demo, 0);
    try {
      const res = await fetch(
        `http://127.0.0.1:${control.port}/devices/02%3A00%3A00%3A00%3Aa0%3A03/ports`,
        {
          method: "POST",
          body: JSON.stringify({ ports: [80, 8080] }),
        },
      );
      expect(res.status).toBe(204);
      const seen = await demo.discovery.observe(new Date(Date.now() + 5000));
      expect(seen.find((s) => s.mac === "02:00:00:00:a0:03")?.ports).toEqual([80, 8080]);
    } finally {
      await control.close();
    }
  });
});
