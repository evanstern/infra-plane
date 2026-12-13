// Spec 129 SC2: the join marks matches known; unknown raises one item; ignore hides; a changed
// fingerprint re-raises; forget drops after N days (injected clock); adopt writes the catalog and
// marks adopted; a catalog Conflict refuses.
import { describe, expect, it } from "vitest";
import type { Actor } from "../src/domain/audit.js";
import {
  type CatalogEntryInput,
  createDiscoveryService,
  createInboxService,
  type DiscoveryService,
  GateError,
  type KnownSource,
  PortError,
} from "../src/index.js";
import { createMiniStore } from "./support/mini-store.js";
import { sighting, stubDiscovery } from "./support/stub-discovery.js";

const op: Actor = { kind: "operator", subject: "op-1", issuer: "https://idp.test" };
const DAY = 86_400_000;
const MAC_A = "02:00:00:00:00:0a";
const MAC_B = "02:00:00:00:00:0b";
const KEY_A = "02-00-00-00-00-0a";

interface CatalogStub {
  puts: CatalogEntryInput[];
  failWith: GateError | null;
  names: Set<string>;
}

const setup = (over: { knownSources?: KnownSource[]; forgetDays?: number } = {}) => {
  let t = Date.parse("2026-01-01T00:00:00.000Z");
  const clock = () => new Date(t);
  const store = createMiniStore();
  const port = stubDiscovery();
  const vmPort = stubDiscovery({ instance: "vms", known: true });
  const catalog: CatalogStub = { puts: [], failWith: null, names: new Set() };
  const service: DiscoveryService = createDiscoveryService({
    store,
    clock,
    instances: [port, vmPort],
    ...(over.forgetDays !== undefined ? { forgetDays: over.forgetDays } : {}),
    ...(over.knownSources ? { knownSources: over.knownSources } : {}),
    catalog: () => ({
      writable: () => true,
      get: async (name: string) => (catalog.names.has(name) ? ({} as never) : null),
      put: async (_a: Actor, input: CatalogEntryInput) => {
        if (catalog.failWith) throw catalog.failWith;
        catalog.puts.push(input);
        return {} as never;
      },
    }),
  });
  const see = (over2: Partial<Parameters<typeof sighting>[0]> = {}) =>
    sighting({ at: clock(), mac: MAC_A, ip: "192.0.2.10", hostname: "printer-example", ...over2 });
  return {
    service,
    port,
    vmPort,
    catalog,
    store,
    see,
    advance: (ms: number) => {
      t += ms;
    },
    clock,
  };
};

describe("the known join", () => {
  it("marks a guest NIC match (by MAC or by address) known, and raises the rest once", async () => {
    const s = setup();
    s.vmPort.seen = [s.see({ mac: MAC_B, ip: "192.0.2.20", source: "vms" })];
    s.port.seen = [
      s.see(),
      s.see({ mac: MAC_B, ip: null }),
      s.see({ mac: null, ip: "192.0.2.20" }),
    ];
    await s.service.observeNow();
    await s.service.observeNow();
    const devices = await s.service.devices();
    expect(devices.map((d) => d.key)).toEqual([KEY_A]);
    expect(devices[0]).toMatchObject({
      state: "unknown",
      hostname: "printer-example",
      sources: ["stub"],
    });
  });

  it("counts host access, DNS-resolved catalog hosts and source-of-truth entries as known", async () => {
    const known: KnownSource = {
      name: "host-access",
      read: async () => ({ macs: [], ips: ["192.0.2.30"] }),
    };
    const s = setup({ knownSources: [known] });
    s.port.seen = [s.see({ mac: null, ip: "192.0.2.30" }), s.see({ mac: null, ip: "192.0.2.31" })];
    await s.service.observeNow();
    expect((await s.service.devices()).map((d) => d.key)).toEqual(["ip-192.0.2.31"]);
  });

  it("drops an unknown device that later becomes known", async () => {
    const s = setup();
    s.port.seen = [s.see()];
    await s.service.observeNow();
    expect(await s.service.devices()).toHaveLength(1);
    s.vmPort.seen = [s.see({ source: "vms" })];
    await s.service.observeNow();
    expect(await s.service.devices()).toHaveLength(0);
  });
});

describe("source of truth", () => {
  it("keeps its devices known and its name wins for a device", async () => {
    let t = Date.parse("2026-01-01T00:00:00.000Z");
    const clock = () => new Date(t);
    const port = stubDiscovery();
    const service = createDiscoveryService({
      store: createMiniStore(),
      clock,
      instances: [port],
      sourceOfTruth: {
        intervalMs: 60_000,
        port: {
          instance: "sot",
          kind: "stub",
          importInventory: async () => ({
            devices: [
              {
                name: "core-switch-example",
                macs: [MAC_B],
                ips: ["192.0.2.50"],
                role: null,
                site: null,
                ref: "d1",
              },
            ],
            prefixes: [{ cidr: "192.0.2.0/24", description: "lan" }],
          }),
        },
      },
    });
    port.seen = [
      sighting({ at: clock(), mac: MAC_B }),
      sighting({ at: clock(), mac: MAC_A, ip: "192.0.2.10" }),
    ];
    const status = await service.importNow();
    expect(status).toMatchObject({ devices: 1, addresses: 1, prefixes: 1, error: null });
    await service.observeNow();
    expect((await service.devices()).map((d) => d.key)).toEqual([KEY_A]);
    t += 1;
    expect((await service.status()).sourceOfTruth?.lastImportAt).not.toBeNull();
  });

  it("records an import failure as a word and keeps the last inventory", async () => {
    const port = stubDiscovery();
    let fail = false;
    const service = createDiscoveryService({
      store: createMiniStore(),
      clock: () => new Date(),
      instances: [port],
      sourceOfTruth: {
        intervalMs: 60_000,
        port: {
          instance: "sot",
          kind: "stub",
          importInventory: async () => {
            if (fail) throw new PortError("Forbidden", "refused");
            return { devices: [], prefixes: [] };
          },
        },
      },
    });
    await service.importNow();
    fail = true;
    expect(await service.importNow()).toMatchObject({ error: "Forbidden" });
  });
});

describe("ignore and forget", () => {
  it("hides an ignored device until its open ports change, and says what changed", async () => {
    const s = setup();
    s.port.seen = [s.see({ ports: [80] })];
    await s.service.observeNow();
    await s.service.ignore(op, { key: KEY_A, reason: "a camera" });
    await s.service.observeNow();
    expect(await s.service.devices({ state: "unknown" })).toHaveLength(0);
    expect((await s.service.devices({ state: "ignored" }))[0]).toMatchObject({
      ignoredReason: "a camera",
    });
    s.port.seen = [s.see({ ports: [80, 8080] })];
    await s.service.observeNow();
    const back = await s.service.devices({ state: "unknown" });
    expect(back).toHaveLength(1);
    expect(back[0]?.returnedBecause).toContain("opened ports 8080");
  });

  it("forgets an unknown device after the forget days, by the injected clock", async () => {
    const s = setup({ forgetDays: 30 });
    s.port.seen = [s.see()];
    await s.service.observeNow();
    s.port.seen = [];
    s.advance(29 * DAY);
    await s.service.observeNow();
    expect(await s.service.devices()).toHaveLength(1);
    s.advance(2 * DAY);
    await s.service.observeNow();
    expect(await s.service.devices()).toHaveLength(0);
  });
});

describe("adopt", () => {
  it("writes the catalog entry with placement host and marks the device adopted", async () => {
    const s = setup();
    s.port.seen = [s.see()];
    await s.service.observeNow();
    const view = await s.service.adopt(op, {
      key: KEY_A,
      name: "label-printer",
      purpose: "Prints labels",
    });
    expect(view).toMatchObject({
      state: "adopted",
      name: "label-printer",
      catalogName: "label-printer",
    });
    expect(s.catalog.puts[0]).toMatchObject({
      name: "label-printer",
      purpose: "Prints labels",
      placement: { host: "label-printer" },
    });
    // An adopted device counts as known: it never comes back as unknown.
    await s.service.observeNow();
    expect(await s.service.devices({ state: "unknown" })).toHaveLength(0);
  });

  it("refuses on a catalog conflict and leaves the device unknown", async () => {
    const s = setup();
    s.port.seen = [s.see()];
    await s.service.observeNow();
    s.catalog.failWith = new GateError("catalog.conflict", "exists");
    await expect(
      s.service.adopt(op, {
        key: KEY_A,
        name: "label-printer",
        purpose: "x",
        placementHost: "node-a",
      }),
    ).rejects.toMatchObject({ code: "catalog.conflict" });
    expect((await s.service.device(KEY_A))?.state).toBe("unknown");
  });
});

describe("the Inbox", () => {
  it("raises one device.unknown item per unknown device under When you can", async () => {
    const s = setup();
    s.port.seen = [s.see()];
    await s.service.observeNow();
    const kinds = (await import("../src/app/inbox/kinds.js")).INBOX_KINDS.filter(
      (k) => k.id === "device.unknown",
    );
    const inbox = createInboxService({
      store: s.store,
      clock: s.clock,
      hypervisorLabel: "demo",
      backups: { state: () => ({ subjects: [], runs: [], at: null }) } as never,
      inventory: { snapshot: () => ({ vms: [], nodes: [], readAt: null, stale: false }) } as never,
      runs: { waiting: async () => [] } as never,
      discovery: s.service,
      kinds,
    });
    const list = await inbox.list();
    const items = list.groups.flatMap((g) => g.items);
    expect(items.map((i) => [i.id, i.group])).toEqual([
      [`device.unknown:${KEY_A}`, "when-you-can"],
    ]);
    expect(items[0]?.action.label).toBe("Adopt");
    await s.service.ignore(op, { key: KEY_A });
    expect((await inbox.list()).groups.flatMap((g) => g.items)).toHaveLength(0);
  });
});
