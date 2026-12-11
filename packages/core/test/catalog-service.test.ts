// T006: the catalog service (spec 046, ADR-0028): cached list with read time and an unreachable
// notice, get, put with actor and version, and port errors mapped to the four catalog.* codes.
import { describe, expect, it } from "vitest";
import {
  type CatalogEntry,
  type CatalogEntryInput,
  type CatalogList,
  createCatalogService,
  GateError,
  PortError,
  type PortErrorCode,
  type ServiceCatalogPort,
} from "../src/index.js";

const NOW = new Date("2026-12-11T12:00:00.000Z");
const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;
const agent = { kind: "agent", keyId: "k1" } as const;

const entry = (name: string, version = 1): CatalogEntry => ({
  name,
  displayName: null,
  purpose: "p",
  placement: null,
  docs: [],
  backup: null,
  notes: "",
  version,
  updatedAt: NOW,
  updatedBy: null,
  sourceId: null,
});
const input = (name: string): CatalogEntryInput => {
  const { version: _v, updatedAt: _u, updatedBy: _b, sourceId: _s, ...rest } = entry(name);
  return rest;
};

interface Stub extends ServiceCatalogPort {
  entries: CatalogEntry[];
  fail: PortErrorCode | null;
  reads: number;
  puts: { expected: number | null; actor: string | null }[];
  write: boolean;
}
const stub = (entries: CatalogEntry[] = []): Stub => {
  const s: Stub = {
    name: "stub-catalog",
    kind: "stub",
    entries,
    fail: null,
    reads: 0,
    puts: [],
    write: true,
    capabilities: () => ({ write: s.write }),
    list: async (): Promise<CatalogList> => {
      s.reads += 1;
      if (s.fail) throw new PortError(s.fail, "down token=abc123");
      return { entries: s.entries, unreadable: [{ sourceId: "x", reason: "bad" }] };
    },
    get: async (name) => {
      if (s.fail) throw new PortError(s.fail, "down");
      return s.entries.find((e) => e.name === name) ?? null;
    },
    put: async (e, expected, actor) => {
      if (s.fail) throw new PortError(s.fail, "put failed token=abc123");
      s.puts.push({ expected, actor });
      return { ...entry(e.name, (expected ?? 0) + 1), ...e, updatedBy: actor };
    },
  };
  return s;
};

let clockMs = NOW.getTime();
const make = (port: ServiceCatalogPort, ttlMs?: number) =>
  createCatalogService(port, {
    clock: () => new Date(clockMs),
    ...(ttlMs === undefined ? {} : { ttlMs }),
  });

const refusal = async (p: Promise<unknown>): Promise<GateError> => {
  const e = await p.then(
    () => null,
    (x: unknown) => x,
  );
  expect(e).toBeInstanceOf(GateError);
  return e as GateError;
};

describe("catalog service", () => {
  it("lists with the read time and serves the cache inside the ttl", async () => {
    clockMs = NOW.getTime();
    const port = stub([entry("shop")]);
    const svc = make(port, 30_000);
    const a = await svc.list();
    expect(a.entries.map((e) => e.name)).toEqual(["shop"]);
    expect(a.unreadable).toHaveLength(1);
    expect(a.readAt).toEqual(NOW);
    expect(a.unreachable).toBeNull();
    clockMs += 10_000;
    await svc.list();
    expect(port.reads).toBe(1);
    clockMs += 30_000;
    await svc.list();
    expect(port.reads).toBe(2);
  });

  it("serves the last good list with a redacted unreachable notice when the read fails", async () => {
    clockMs = NOW.getTime();
    const port = stub([entry("shop")]);
    const svc = make(port, 1000);
    await svc.list();
    port.fail = "Unreachable";
    clockMs += 5000;
    const b = await svc.list();
    expect(b.entries.map((e) => e.name)).toEqual(["shop"]);
    expect(b.readAt).toEqual(NOW);
    expect(b.unreachable).not.toBeNull();
    expect(b.unreachable).not.toContain("abc123");
  });

  it("an unreachable catalog never read gives an empty list and the notice", async () => {
    const port = stub();
    port.fail = "Unreachable";
    const r = await make(port).list();
    expect(r).toMatchObject({ entries: [], unreadable: [], readAt: null });
    expect(r.unreachable).not.toBeNull();
  });

  it("get returns the entry or null, and maps an unreachable read", async () => {
    const port = stub([entry("shop")]);
    const svc = make(port);
    expect((await svc.get("shop"))?.name).toBe("shop");
    expect(await svc.get("nope")).toBeNull();
    port.fail = "Unreachable";
    expect((await refusal(svc.get("shop"))).code).toBe("unreachable");
  });

  it("put records the actor key and version, and drops the cache", async () => {
    const port = stub([entry("shop")]);
    const svc = make(port, 60_000);
    await svc.list();
    const saved = await svc.put(operator, input("shop"), 1);
    expect(port.puts).toEqual([{ expected: 1, actor: "operator:https://idp.test|op-1" }]);
    expect(saved.version).toBe(2);
    await svc.list();
    expect(port.reads).toBe(2);
  });

  it("put is for operators only and needs a writable catalog", async () => {
    const port = stub();
    const svc = make(port);
    expect((await refusal(svc.put(agent, input("shop"), null))).code).toBe("not-operator");
    port.write = false;
    expect((await refusal(svc.put(operator, input("shop"), null))).code).toBe("catalog.read_only");
    expect(port.puts).toEqual([]);
  });

  it.each([
    ["Conflict", "catalog.conflict"],
    ["Exists", "catalog.conflict"],
    ["NotFound", "catalog.not_found"],
    ["Unsupported", "catalog.read_only"],
    ["Forbidden", "catalog.read_only"],
    ["Invalid", "catalog.invalid"],
    ["Unreachable", "unreachable"],
  ] as const)("maps a %s port error to %s without the port's text", async (portCode, code) => {
    const port = stub();
    port.fail = portCode;
    const e = await refusal(make(port).put(operator, input("shop"), null));
    expect(e.code).toBe(code);
    expect(e.message).not.toContain("abc123");
  });

  it("refuses a bad name before the port is touched", async () => {
    const port = stub();
    const e = await refusal(make(port).put(operator, { ...input("Bad Name") }, null));
    expect(e.code).toBe("catalog.invalid");
    expect(port.puts).toEqual([]);
  });
});
