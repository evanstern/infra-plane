// Spec 074 T001: the network contract: declarations, deployment file, plan request, target and
// fingerprint, the two new error codes and the record-table text.
import { describe, expect, it } from "vitest";
import {
  declarationsFileSchema,
  ERROR_CODES,
  isNetworkPlanAction,
  NETWORK_ERROR_WORDS,
  networkFileSchema,
  parseRecordTable,
  planChangeRequestSchema,
  planFingerprintSchema,
  planTargetSchema,
} from "../src/index.js";

const route = {
  name: "shop",
  proxy: "edge",
  hosts: ["shop.example.internal"],
  target: "service:shop",
};

describe("declarations file", () => {
  it("fills defaults and accepts a route and a record", () => {
    const f = declarationsFileSchema.parse({
      routes: [route],
      records: [{ name: "shop.example.internal", dns: "lan", type: "A", value: "192.0.2.10" }],
    });
    expect(f.routes[0]).toMatchObject({ path: null, port: null, entryPoints: [], tls: false });
    expect(f.records[0]?.adopt).toBe(false);
  });

  it("refuses an unknown key, a bad name, a bad record type and an empty host list", () => {
    const bad = (v: unknown) => expect(declarationsFileSchema.safeParse(v).success).toBe(false);
    bad({ routes: [{ ...route, surprise: 1 }] });
    bad({ routes: [{ ...route, name: "Shop_1" }] });
    bad({ routes: [{ ...route, hosts: [] }] });
    bad({ records: [{ name: "a", dns: "lan", type: "MX", value: "x" }] });
    bad({ extra: [] });
  });
});

describe("deployment file", () => {
  it("accepts instances and refuses a stray key", () => {
    const ok = networkFileSchema.parse({
      declarations: "network.yml",
      proxies: [{ id: "edge", adapter: "traefik-file", dir: "/etc/traefik/dynamic" }],
      dns: [{ id: "lan", adapter: "pihole", url: "http://pihole.example.internal" }],
    });
    expect(ok.proxies[0]).toMatchObject({ transport: "local", prefix: "ip-" });
    expect(
      networkFileSchema.safeParse({
        declarations: "x",
        dns: [{ id: "a", adapter: "pihole", password: "x" }],
      }).success,
    ).toBe(false);
  });
});

describe("network plans on the wire", () => {
  it("route.sync names a proxy and dns.sync a DNS instance, in params only", () => {
    const ok = (v: unknown) => planChangeRequestSchema.safeParse(v).success;
    expect(ok({ action: "route.sync", params: { proxy: "edge" } })).toBe(true);
    expect(ok({ action: "dns.sync", params: { dns: "lan" } })).toBe(true);
    expect(ok({ action: "route.sync", params: { dns: "lan" } })).toBe(false);
    expect(ok({ action: "route.sync", vmid: 1, params: { proxy: "edge" } })).toBe(false);
    expect(ok({ action: "dns.sync" })).toBe(false);
    expect(isNetworkPlanAction("dns.sync")).toBe(true);
    expect(isNetworkPlanAction("host.patch")).toBe(false);
  });

  it("parses the network target and fingerprint", () => {
    expect(
      planTargetSchema.safeParse({
        kind: "network",
        role: "proxy",
        instance: "edge",
        name: "edge",
        revision: "r1",
        vmid: null,
      }).success,
    ).toBe(true);
    expect(
      planFingerprintSchema.safeParse({
        instance: "edge",
        role: "proxy",
        liveHash: "a",
        desiredHash: "b",
        targetCounter: 0,
      }).success,
    ).toBe(true);
  });

  it("registers the error codes and the six error words", () => {
    expect(ERROR_CODES["routes.up_to_date"].status).toBe(409);
    expect(ERROR_CODES["dns.up_to_date"].status).toBe(409);
    expect(NETWORK_ERROR_WORDS).toEqual([
      "unreachable",
      "auth",
      "timeout",
      "refused",
      "conflict",
      "unparseable",
    ]);
  });

  it("reads a record table", () => {
    const rows = parseRecordTable(
      "add\ta.example.internal\tA\t\t192.0.2.1\nnote\nremove\tb\tCNAME\tx\t",
    );
    expect(rows).toEqual([
      { op: "add", name: "a.example.internal", type: "A", before: "", after: "192.0.2.1" },
      { op: "remove", name: "b", type: "CNAME", before: "x", after: "" },
    ]);
  });
});
