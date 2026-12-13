// The `hypervisor` metrics-history adapter over Proxmox's RRD (spec 130 SC2): the month timeframe's
// 30-minute points averaged to hours, for a VM and for a node, through the shared contract.
import { createHypervisorHistory, HOUR_MS } from "@infra-plane/core";
import { metricsHistoryContract } from "@infra-plane/core/test/contract";
import { describe, expect, it } from "vitest";
import { createProxmoxHypervisor } from "../src/index.js";
import {
  FIXTURE_TOKEN_ID,
  FIXTURE_TOKEN_SECRET,
  startPveFixture,
} from "./fixtures/pve-fixture-server.js";

/** The fixture's RRD ends at this time; the clock sits half an hour after it. */
const END = 1_700_100_000_000;
const NOW = new Date(END + 30 * 60_000);
const setup = async () => {
  const fixture = await startPveFixture();
  const hv = createProxmoxHypervisor({
    baseUrl: fixture.baseUrl,
    tokenId: FIXTURE_TOKEN_ID,
    tokenSecret: FIXTURE_TOKEN_SECRET,
  });
  const history = createHypervisorHistory({
    name: "pve-example",
    hypervisor: hv,
    clock: () => NOW,
  });
  return { fixture, hv, history };
};
const deadline = () => new Date(NOW.getTime() + 5000);

describe("hypervisor history over Proxmox RRD", () => {
  it("averages the month's 30-minute points to hours for a VM", async () => {
    const { fixture, hv, history } = await setup();
    try {
      const to = new Date(Math.floor(NOW.getTime() / HOUR_MS) * HOUR_MS);
      const from = new Date(to.getTime() - 72 * HOUR_MS);
      const points = await history.series("vm:101", "cpu", from, to, deadline());
      const raw = (await hv.vmMetrics?.({ node: "pve-a", vmid: 101 }, "month"))?.points ?? [];
      expect(raw.length).toBe(1440);
      expect(points.length).toBeGreaterThanOrEqual(70);
      for (const p of points.slice(0, 5)) {
        const inHour = raw.filter(
          (r) => r.at.getTime() >= p.hour.getTime() && r.at.getTime() < p.hour.getTime() + HOUR_MS,
        );
        expect(inHour).toHaveLength(2);
        const mean = inHour.reduce((n, r) => n + (r.cpuPct ?? 0), 0) / 2;
        expect(p.value).toBeCloseTo(mean, 1);
      }
    } finally {
      await fixture.close();
    }
  });

  it("serves a node's cpu, and covers only what the hypervisor can read", async () => {
    const { fixture, history } = await setup();
    try {
      expect(history.covers("node:pve-a", "cpu")).toBe(true);
      expect(history.covers("vm:101", "events:backup.run")).toBe(false);
      expect(history.covers("host:pve-a", "cpu")).toBe(false);
      const to = new Date(Math.floor(NOW.getTime() / HOUR_MS) * HOUR_MS);
      const points = await history.series(
        "node:pve-a",
        "cpu",
        new Date(to.getTime() - 24 * HOUR_MS),
        to,
        deadline(),
      );
      expect(points.length).toBeGreaterThanOrEqual(23);
    } finally {
      await fixture.close();
    }
  });
});

metricsHistoryContract("metrics-history hypervisor over the Proxmox fixture", async () => {
  const { fixture, history } = await setup();
  const to = new Date(Math.floor(NOW.getTime() / HOUR_MS) * HOUR_MS);
  return {
    source: history,
    now: () => NOW,
    fixtures: {
      subject: "vm:101",
      signal: "cpu",
      from: new Date(to.getTime() - 24 * HOUR_MS),
      to,
      uncovered: { subject: "host:node-a", signal: "cpu" },
      unknown: "vm:424242",
    },
    cleanup: () => fixture.close(),
  };
});
