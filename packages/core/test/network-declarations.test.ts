import { describe, expect, it } from "vitest";
import {
  checkInstances,
  DeclarationsError,
  parseDeclarations,
  resolveRoute,
} from "../src/app/network/declarations.js";

const yaml = `
routes:
  - name: shop
    proxy: edge
    hosts: [shop.example.internal]
    target: service:shop
    port: 8080
  - name: wiki
    proxy: edge
    hosts: [wiki.example.internal]
    target: http://192.0.2.5:3000
records:
  - { name: shop.example.internal, dns: lan, type: A, value: 192.0.2.10 }
`;

const err = (text: string, file = "network.yml"): string => {
  try {
    parseDeclarations(text, file);
  } catch (e) {
    expect(e).toBeInstanceOf(DeclarationsError);
    return (e as Error).message;
  }
  throw new Error("expected a refusal");
};

describe("parseDeclarations", () => {
  it("reads YAML and JSON alike, with defaults", () => {
    const y = parseDeclarations(yaml, "network.yml");
    expect(y.routes).toHaveLength(2);
    expect(y.routes[0]?.tls).toBe(false);
    const j = parseDeclarations(
      JSON.stringify({
        records: [{ name: "a.example.internal", dns: "lan", type: "A", value: "192.0.2.1" }],
      }),
      "network.json",
    );
    expect(j.records[0]?.adopt).toBe(false);
    expect(parseDeclarations("", "empty.yml")).toEqual({ routes: [], records: [] });
  });

  it("names the file, the entry and the rule", () => {
    expect(
      err(
        "routes:\n  - name: Bad_Name\n    proxy: edge\n    hosts: [a.example.internal]\n    target: http://x.example.internal",
      ),
    ).toMatch(/^network\.yml: routes\[0\] \(Bad_Name\) name: /);
    expect(
      err(
        "routes:\n  - name: a\n    proxy: edge\n    hosts: []\n    target: http://x.example.internal",
      ),
    ).toMatch(/routes\[0\] \(a\) hosts: /);
    expect(err("routes: [ {")).toMatch(/^network\.yml/);
    expect(err("extra: 1")).toMatch(/network\.yml: the file/);
  });

  it("refuses two routes that render to the same file name, naming both", () => {
    const m = err(
      "routes:\n  - {name: a, proxy: edge, hosts: [a.example.internal], target: 'http://x.example.internal'}\n  - {name: a, proxy: edge, hosts: [b.example.internal], target: 'http://y.example.internal'}",
    );
    expect(m).toContain("routes[1] (a)");
    expect(m).toContain("routes[0] (a)");
    expect(m).toContain("same file name");
  });

  it("refuses a repeated record and an unknown instance", () => {
    const r = "{name: a.example.internal, dns: lan, type: A, value: 192.0.2.1}";
    expect(err(`records:\n  - ${r}\n  - ${r}`)).toContain("repeats records[0]");
    const f = parseDeclarations(yaml, "network.yml");
    expect(() => checkInstances(f, "network.yml", ["edge"], ["other"])).toThrow(
      /no DNS instance "lan"/,
    );
    expect(() => checkInstances(f, "network.yml", ["x"], ["lan"])).toThrow(
      /no proxy instance "edge"/,
    );
    expect(() => checkInstances(f, "network.yml", ["edge"], ["lan"])).not.toThrow();
  });
});

describe("resolveRoute", () => {
  const resolver = {
    placementHost: async (s: string) => (s === "shop" ? "docker-example-01" : null),
    addressOf: (h: string) => (h === "docker-example-01" ? "192.0.2.20" : null),
  };
  const [shop, wiki] = parseDeclarations(yaml, "n.yml").routes;

  it("uses a URL as written", async () => {
    const r = await resolveRoute(wiki as never, resolver);
    expect(r.resolved?.target).toBe("http://192.0.2.5:3000");
  });

  it("resolves a service through placement and the declared port", async () => {
    const r = await resolveRoute(shop as never, resolver);
    expect(r.resolved?.target).toBe("http://192.0.2.20:8080");
  });

  it("resolves a stack target and brackets an IPv6 address", async () => {
    const r = await resolveRoute(
      { ...(shop as object), target: "stack:docker-example-01/shop" } as never,
      { ...resolver, addressOf: () => "2001:db8::5" },
    );
    expect(r.resolved?.target).toBe("http://[2001:db8::5]:8080");
  });

  it("leaves an unresolvable target unresolved for that route only", async () => {
    const base = shop as never;
    expect(
      (await resolveRoute({ ...(shop as object), target: "service:ghost" } as never, resolver))
        .resolved,
    ).toBeNull();
    const noPort = await resolveRoute({ ...(shop as object), port: null } as never, resolver);
    expect(noPort).toMatchObject({ resolved: null });
    expect((noPort as { detail: string }).detail).toMatch(/needs the route's port/);
    expect(
      (await resolveRoute({ ...(shop as object), target: "ftp://x" } as never, resolver)).resolved,
    ).toBeNull();
    expect(
      (
        await resolveRoute(
          { ...(shop as object), target: "http://u:p@x.example.internal" } as never,
          resolver,
        )
      ).resolved,
    ).toBeNull();
    expect((await resolveRoute(base, { ...resolver, addressOf: () => null })).resolved).toBeNull();
  });
});
