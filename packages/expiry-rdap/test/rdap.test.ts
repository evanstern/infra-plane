// Spec 065 T001: the rdap adapter against recorded JSON fixtures; no network. A fake fetch maps
// request URLs to fixtures and records what was asked.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expiryContract } from "@infra-plane/core/test/contract";
import { describe, expect, it } from "vitest";
import { baseFromBootstrap, createRdapExpiry, expirationOf, type FetchLike } from "../src/index.js";

const dir = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const fixture = (n: string): unknown => JSON.parse(readFileSync(join(dir, n), "utf8"));
const soon = () => new Date(Date.now() + 5_000);

type Reply = { status: number; body?: unknown } | "hang" | "throw";

const fakeFetch = (routes: Record<string, Reply>) => {
  const asked: string[] = [];
  const f: FetchLike = (url, init) => {
    asked.push(url);
    const r = routes[url];
    if (r === undefined) return Promise.resolve({ ok: false, status: 404, json: async () => ({}) });
    if (r === "throw") return Promise.reject(new Error("connect ECONNREFUSED"));
    if (r === "hang")
      return new Promise((_, reject) =>
        init.signal.addEventListener("abort", () => reject(new Error("aborted"))),
      );
    return Promise.resolve({
      ok: r.status >= 200 && r.status < 300,
      status: r.status,
      json: async () => r.body,
    });
  };
  return { f, asked };
};

const BOOT = "https://data.iana.example.invalid/rdap/dns.json";
const REG = "https://rdap.registry-example.invalid";

const build = (
  routes: Record<string, Reply>,
  domains = [{ domain: "shop.example", entity: "service:shop" }],
) => {
  const ff = fakeFetch(routes);
  return {
    ...ff,
    port: createRdapExpiry({
      name: "rdap-example",
      domains,
      bootstrapUrl: BOOT,
      fetch: ff.f,
      timeoutMs: 300,
    }),
  };
};

describe("rdap adapter", () => {
  it("reads the expiration event, finding the registry through the bootstrap file", async () => {
    const { port, asked } = build({
      [BOOT]: { status: 200, body: fixture("bootstrap.json") },
      [`${REG}/domain/shop.example`]: { status: 200, body: fixture("domain-example.json") },
    });
    const read = await port.read(soon());
    expect(read.errors).toEqual([]);
    expect(read.items).toHaveLength(1);
    expect(read.items[0]).toMatchObject({
      id: "rdap-example:domain:shop.example",
      kind: "domain",
      subject: "shop.example",
      entity: "service:shop",
    });
    expect(read.items[0]?.notAfter.toISOString()).toBe("2027-03-04T10:00:00.000Z");
    expect(asked).toEqual([BOOT, `${REG}/domain/shop.example`]);
  });

  it("reads the bootstrap file once for several domains", async () => {
    const { port, asked } = build(
      {
        [BOOT]: { status: 200, body: fixture("bootstrap.json") },
        [`${REG}/domain/shop.example`]: { status: 200, body: fixture("domain-example.json") },
        [`${REG}/domain/blog.example`]: { status: 200, body: fixture("domain-example.json") },
      },
      [
        { domain: "shop.example", entity: "service:shop" },
        { domain: "blog.example", entity: "service:shop" },
      ],
    );
    await port.read(soon());
    expect(asked.filter((u) => u === BOOT)).toHaveLength(1);
  });

  it("uses a domain's own rdapUrl and does not touch the bootstrap file", async () => {
    const own = "https://rdap.own-registry.invalid/v1";
    const ff = fakeFetch({
      [`${own}/domain/mine.example`]: { status: 200, body: fixture("domain-example.json") },
    });
    const port = createRdapExpiry({
      name: "rdap-example",
      domains: [{ domain: "mine.example", rdapUrl: own }],
      bootstrapUrl: BOOT,
      fetch: ff.f,
    });
    const read = await port.read(soon());
    expect(read.items).toHaveLength(1);
    expect(ff.asked).toEqual([`${own}/domain/mine.example`]);
  });

  it("names a 404 as not-found and an unlisted registry as unsupported", async () => {
    const { port } = build({ [BOOT]: { status: 200, body: fixture("bootstrap.json") } }, [
      { domain: "gone.example", entity: "service:x" },
      { domain: "odd.zzz", entity: "service:x" },
    ]);
    const read = await port.read(soon());
    expect(read.items).toEqual([]);
    expect(read.errors).toEqual([
      { id: "rdap-example:domain:gone.example", word: "not-found" },
      { id: "rdap-example:domain:odd.zzz", word: "unsupported" },
    ]);
  });

  it("names a domain without an expiration event as invalid, a refusal as forbidden", async () => {
    const { port } = build(
      {
        [BOOT]: { status: 200, body: fixture("bootstrap.json") },
        [`${REG}/domain/quiet.example`]: {
          status: 200,
          body: fixture("domain-no-expiration.json"),
        },
        [`${REG}/domain/locked.example`]: { status: 403 },
        [`${REG}/domain/busy.example`]: { status: 429 },
      },
      [{ domain: "quiet.example" }, { domain: "locked.example" }, { domain: "busy.example" }].map(
        (d) => ({ ...d, entity: "service:x" }),
      ),
    );
    const read = await port.read(soon());
    expect(read.errors.map((e) => e.word)).toEqual(["invalid", "forbidden", "unreachable"]);
  });

  it("times out a registry that never answers", async () => {
    const { port } = build({
      [BOOT]: { status: 200, body: fixture("bootstrap.json") },
      [`${REG}/domain/shop.example`]: "hang",
    });
    const read = await port.read(soon());
    expect(read.errors).toEqual([{ id: "rdap-example:domain:shop.example", word: "timeout" }]);
  });

  it("reports a failing bootstrap file per domain with its word", async () => {
    const { port } = build({ [BOOT]: "throw" });
    const read = await port.read(soon());
    expect(read.errors).toEqual([{ id: "rdap-example:domain:shop.example", word: "unreachable" }]);
  });

  it("parses the bootstrap file and the event by their shapes", () => {
    expect(baseFromBootstrap(fixture("bootstrap.json"), "A.Example")).toBe(`${REG}/`);
    expect(baseFromBootstrap(fixture("bootstrap.json"), "x.internal")).toBe(
      "https://rdap.internal-registry.invalid/rdap/",
    );
    expect(baseFromBootstrap({}, "a.example")).toBeNull();
    expect(expirationOf({ events: [] })).toBeNull();
  });

  expiryContract("expiry-rdap", async () => {
    const { port } = build({
      [BOOT]: { status: 200, body: fixture("bootstrap.json") },
      [`${REG}/domain/shop.example`]: { status: 200, body: fixture("domain-example.json") },
    });
    return {
      port,
      fixtures: {
        item: { id: "rdap-example:domain:shop.example", kind: "domain", subject: "shop.example" },
      },
      cleanup: async () => undefined,
    };
  });
});
