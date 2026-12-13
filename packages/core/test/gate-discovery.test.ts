// Spec 129 SC1/SC3: the discovery family. A scan plan shows subnet, probes and traffic and sends
// nothing before approval; only an operator applies a scan; a subnet off the allow list is refused;
// adopt writes the catalog entry; ignore hides the device; a changed device is drift; a catalog
// conflict refuses.
import { PLAN_ACTIONS } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createDiscoveryService } from "../src/app/discovery/service.js";
import { isGateError, type PlanRecord } from "../src/domain/plan.js";
import { RISKY_ACTIONS } from "../src/domain/risk.js";
import type { CatalogEntryInput } from "../src/index.js";
import { agentCaller, type Harness, makeHarness, opCaller, operator } from "./support/harness.js";
import { createMiniStore } from "./support/mini-store.js";
import { sighting, stubDiscovery } from "./support/stub-discovery.js";

const MAC = "02:00:00:00:00:0a";
const KEY = "02-00-00-00-00-0a";
const START = Date.parse("2026-01-01T00:00:00.000Z");

const setup = async () => {
  const store = createMiniStore();
  const port = stubDiscovery({ instance: "scanner", scan: true });
  const puts: CatalogEntryInput[] = [];
  const names = new Set<string>();
  const service = createDiscoveryService({
    store,
    clock: () => new Date(START),
    instances: [port],
    subnets: [{ cidr: "192.0.2.0/24", probes: ["ping", "tcp-top"], instance: "scanner" }],
    catalog: () => ({
      writable: () => true,
      get: async (n: string) => (names.has(n) ? ({} as never) : null),
      put: async (_a, input: CatalogEntryInput) => {
        puts.push(input);
        return {} as never;
      },
    }),
  });
  port.seen = [
    sighting({ at: new Date(START), mac: MAC, ip: "192.0.2.10", hostname: "printer-example" }),
  ];
  await service.observeNow();
  const h: Harness = makeHarness({ store, discovery: { discovery: service } });
  return { h, port, service, puts, names };
};

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    if (isGateError(e)) return e.code;
    throw e;
  }
  return "no error";
};

const finish = async (s: Awaited<ReturnType<typeof setup>>, p: PlanRecord): Promise<PlanRecord> => {
  const approved = await s.h.gate.approve(operator, "Op", p.id, p.version);
  const applied = await s.h.gate.applyChange(opCaller, approved.id, { waitSec: 5 });
  await s.h.gate.idle();
  return s.h.gate.getPlan(applied.id);
};

describe("the tables", () => {
  it("appends the three actions last, unguarded by a snapshot", () => {
    expect(PLAN_ACTIONS.slice(-3)).toEqual(["network.scan", "device.adopt", "device.ignore"]);
    for (const a of ["network.scan", "device.adopt", "device.ignore"] as const) {
      expect(RISKY_ACTIONS[a]).toBe(false);
    }
  });
});

describe("network.scan", () => {
  it("previews subnet, probes and traffic and sends nothing before approval", async () => {
    const s = await setup();
    const p = await s.h.gate.planChange(opCaller, {
      action: "network.scan",
      params: { subnet: "192.0.2.0/24", probes: ["ping"] },
    });
    expect(p.status).toBe("pending");
    expect(p.previews?.[0]?.kind).toBe("network-scan");
    expect(p.previews?.[0]?.text).toContain("192.0.2.0/24");
    expect(p.previews?.[0]?.text).toContain("ping");
    expect(s.port.scans).toEqual([]);
  });

  it("refuses a subnet off the allow list", async () => {
    const s = await setup();
    expect(
      await codeOf(
        s.h.gate.planChange(opCaller, {
          action: "network.scan",
          params: { subnet: "198.51.100.0/24" },
        }),
      ),
    ).not.toBe("no error");
  });

  it("runs once approved and merges what answered", async () => {
    const s = await setup();
    s.port.scanned = [
      sighting({ at: new Date(START), mac: "02:00:00:00:00:0b", ip: "192.0.2.11" }),
    ];
    const p = await s.h.gate.planChange(opCaller, {
      action: "network.scan",
      params: { subnet: "192.0.2.0/24", probes: ["ping"] },
    });
    const done = await finish(s, p);
    expect(done.status).toBe("applied");
    expect(s.port.scans).toHaveLength(1);
    expect((await s.service.devices()).map((d) => d.key).sort()).toEqual([
      KEY,
      "02-00-00-00-00-0b",
    ]);
  });

  it("is operator only to apply", async () => {
    const s = await setup();
    const p = await s.h.gate.planChange(agentCaller, {
      action: "network.scan",
      params: { subnet: "192.0.2.0/24", probes: ["ping"] },
    });
    const approved = await s.h.gate.approve(operator, "Op", p.id, p.version);
    expect(await codeOf(s.h.gate.applyChange(agentCaller, approved.id, { waitSec: 1 }))).not.toBe(
      "no error",
    );
    expect(s.port.scans).toEqual([]);
  });
});

describe("device.adopt and device.ignore", () => {
  it("adopt writes the catalog entry and marks the device adopted", async () => {
    const s = await setup();
    const p = await s.h.gate.planChange(opCaller, {
      action: "device.adopt",
      params: { key: KEY, name: "printer-example", purpose: "Office printer" },
    });
    expect(s.puts).toEqual([]);
    const done = await finish(s, p);
    expect(done.status).toBe("applied");
    expect(s.puts).toHaveLength(1);
    expect((await s.service.device(KEY))?.state).toBe("adopted");
  });

  it("refuses to plan an adoption whose name the catalog has", async () => {
    const s = await setup();
    s.names.add("printer-example");
    expect(
      await codeOf(
        s.h.gate.planChange(opCaller, {
          action: "device.adopt",
          params: { key: KEY, name: "printer-example", purpose: "Office printer" },
        }),
      ),
    ).toBe("catalog.conflict");
  });

  it("treats a device that changed since planning as drift", async () => {
    const s = await setup();
    const p = await s.h.gate.planChange(opCaller, {
      action: "device.ignore",
      params: { key: KEY },
    });
    const approved = await s.h.gate.approve(operator, "Op", p.id, p.version);
    s.port.seen = [
      sighting({
        at: new Date(START),
        mac: MAC,
        ip: "192.0.2.10",
        hostname: "printer-example",
        ports: [80],
      }),
    ];
    await s.service.observeNow();
    expect(await codeOf(s.h.gate.applyChange(opCaller, approved.id, { waitSec: 1 }))).not.toBe(
      "no error",
    );
    expect((await s.service.device(KEY))?.state).toBe("unknown");
  });

  it("ignore hides the device", async () => {
    const s = await setup();
    const p = await s.h.gate.planChange(opCaller, {
      action: "device.ignore",
      params: { key: KEY, reason: "a neighbour's" },
    });
    const done = await finish(s, p);
    expect(done.status).toBe("applied");
    expect((await s.service.device(KEY))?.state).toBe("ignored");
  });
});
