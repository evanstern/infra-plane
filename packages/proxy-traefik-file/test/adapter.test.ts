import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  isNetworkError,
  type ManagedDirTransport,
  type ManagedFile,
  NetworkError,
  type ResolvedRoute,
} from "@infra-plane/core";
import { afterEach, describe, expect, it } from "vitest";
import {
  createLocalTransport,
  createTraefikFileProxy,
  HEADER,
  renderRoute,
  ruleOf,
} from "../src/index.js";

const route = (over: Partial<ResolvedRoute> = {}): ResolvedRoute => ({
  name: "shop",
  hosts: ["shop.example.internal"],
  path: null,
  target: "http://192.0.2.10:8080",
  entryPoints: ["websecure"],
  middlewares: ["auth"],
  tls: true,
  ...over,
});
const future = () => new Date(Date.now() + 10_000);

describe("render", () => {
  it("writes the header, one router and one service, deterministically", () => {
    const a = renderRoute("ip-", route());
    expect(a).toBe(renderRoute("ip-", route()));
    expect(a.split("\n")[0]).toBe(HEADER);
    expect(a).toBe(
      [
        HEADER,
        "http:",
        "  routers:",
        "    ip-shop:",
        '      rule: "Host(`shop.example.internal`)"',
        '      service: "ip-shop"',
        '      entryPoints: ["websecure"]',
        '      middlewares: ["auth"]',
        "      tls: {}",
        "  services:",
        "    ip-shop:",
        "      loadBalancer:",
        "        servers:",
        '          - url: "http://192.0.2.10:8080"',
        "",
      ].join("\n"),
    );
  });

  it("builds rules for several hosts, a path, a wildcard and a certificate resolver", () => {
    expect(ruleOf({ hosts: ["a.example.internal", "b.example.internal"], path: "/api" })).toBe(
      "(Host(`a.example.internal`) || Host(`b.example.internal`)) && PathPrefix(`/api`)",
    );
    expect(ruleOf({ hosts: ["*.example.internal"], path: null })).toBe(
      "HostRegexp(`^[^.]+\\.example\\.internal$`)",
    );
    const t = renderRoute("ip-", route({ tls: "le", entryPoints: [], middlewares: [] }));
    expect(t).toContain('        certResolver: "le"');
    expect(t).not.toContain("entryPoints");
    expect(renderRoute("ip-", route({ tls: false }))).not.toContain("tls");
  });

  it("cannot be broken out of by a hostile value", () => {
    const t = renderRoute("ip-", route({ target: 'http://x.example.internal"\n  evil: 1' }));
    expect(t.split("\n").filter((l) => l.startsWith("  evil"))).toEqual([]);
  });
});

describe("local transport", () => {
  let dir = "";
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it("writes atomically, leaves no temporary file, and lists only prefixed .yml files", async () => {
    dir = await mkdtemp(join(tmpdir(), "ip-traefik-"));
    const t = createLocalTransport({ dir, prefix: "ip-" });
    await t.write("ip-a.yml", "one\n", future());
    await t.write("ip-a.yml", "two\n", future());
    await writeFile(join(dir, "other.yml"), "x");
    await writeFile(join(dir, "ip-a.yml.old"), "x");
    expect(await readFile(join(dir, "ip-a.yml"), "utf8")).toBe("two\n");
    expect((await readdir(dir)).filter((n) => n.endsWith(".tmp"))).toEqual([]);
    expect((await t.list(future())).map((f) => f.name)).toEqual(["ip-a.yml"]);
    await t.remove("ip-a.yml", future());
    expect(await t.list(future())).toEqual([]);
  });

  it("refuses names outside the prefix and any path trick", async () => {
    dir = await mkdtemp(join(tmpdir(), "ip-traefik-"));
    const t = createLocalTransport({ dir, prefix: "ip-" });
    for (const name of [
      "other.yml",
      "../ip-a.yml",
      "ip-/../x.yml",
      "ip-a/b.yml",
      ".ip-a.yml",
      "ip-a.txt",
      "ip-.yml",
    ]) {
      const e = await t.write(name, "x", future()).catch((x: unknown) => x);
      expect(isNetworkError(e, "refused")).toBe(true);
      const r = await t.remove(name, future()).catch((x: unknown) => x);
      expect(isNetworkError(r, "refused")).toBe(true);
    }
    expect(await readdir(dir)).toEqual([]);
  });

  it("maps a missing directory to unreachable", async () => {
    const t = createLocalTransport({ dir: join(tmpdir(), "ip-does-not-exist-xyz"), prefix: "ip-" });
    const e = await t.list(future()).catch((x: unknown) => x);
    expect(isNetworkError(e, "unreachable")).toBe(true);
  });
});

/** A transport over a Map that records every call, to prove what the adapter asks of it. */
const memoryTransport = (seed: Record<string, string> = {}) => {
  const files = new Map(Object.entries(seed));
  const calls: string[] = [];
  const t: ManagedDirTransport & { failWrite: string | null } = {
    kind: "memory",
    failWrite: null,
    async list(): Promise<readonly ManagedFile[]> {
      calls.push("list");
      return [...files.entries()].map(([name, content]) => ({ name, content }));
    },
    async write(name, content) {
      calls.push(`write ${name}`);
      if (t.failWrite === name) throw new NetworkError("refused", "no");
      files.set(name, content);
    },
    async remove(name) {
      calls.push(`remove ${name}`);
      files.delete(name);
    },
  };
  return { t, files, calls };
};

describe("traefik-file adapter over a fake transport", () => {
  it("lists only files that carry the header and never overwrites or deletes a foreign file", async () => {
    const own = renderRoute("ip-", route());
    const { t, files, calls } = memoryTransport({
      "ip-shop.yml": own,
      "ip-hand.yml": "http: {}\n",
    });
    const p = createTraefikFileProxy({ id: "edge", transport: t });
    expect((await p.listLive(future())).map((f) => f.name)).toEqual(["shop"]);
    const hand = p.render([route({ name: "hand" })])[0];
    const r = await p.apply(
      [
        { op: "add", name: "hand", file: "ip-hand.yml", content: hand?.content ?? "" },
        { op: "remove", name: "hand", file: "ip-hand.yml", content: null },
      ],
      future(),
    );
    expect(r.map((x) => [x.ok, x.errorWord])).toEqual([
      [false, "conflict"],
      [false, "conflict"],
    ]);
    expect(files.get("ip-hand.yml")).toBe("http: {}\n");
    expect(calls.filter((c) => c !== "list")).toEqual([]);
  });

  it("refuses a change whose file name is not the route's, or whose content lacks the header", async () => {
    const { t, calls } = memoryTransport();
    const p = createTraefikFileProxy({ id: "edge", transport: t });
    const r = await p.apply(
      [
        { op: "add", name: "a", file: "ip-b.yml", content: `${HEADER}\n` },
        { op: "add", name: "a", file: "ip-a.yml", content: "no header\n" },
        { op: "add", name: "../a", file: "ip-../a.yml", content: `${HEADER}\n` },
      ],
      future(),
    );
    expect(r.map((x) => x.errorWord)).toEqual(["refused", "refused", "refused"]);
    expect(calls.filter((c) => c !== "list")).toEqual([]);
  });

  it("reports a transport failure per item and goes on", async () => {
    const { t, files } = memoryTransport();
    t.failWrite = "ip-a.yml";
    const p = createTraefikFileProxy({ id: "edge", transport: t });
    const [a, b] = p.render([route({ name: "a" }), route({ name: "b" })]);
    const r = await p.apply(
      [
        { op: "add", name: "a", file: a?.file ?? "", content: a?.content ?? "" },
        { op: "add", name: "b", file: b?.file ?? "", content: b?.content ?? "" },
      ],
      future(),
    );
    expect(r.map((x) => [x.ok, x.errorWord])).toEqual([
      [false, "refused"],
      [true, null],
    ]);
    expect([...files.keys()]).toEqual(["ip-b.yml"]);
  });

  it("honours a custom prefix", async () => {
    const { t, files } = memoryTransport();
    const p = createTraefikFileProxy({ id: "edge", transport: t, prefix: "managed-" });
    const f = p.render([route()])[0];
    expect(f?.file).toBe("managed-shop.yml");
    await p.apply(
      [{ op: "add", name: "shop", file: f?.file ?? "", content: f?.content ?? "" }],
      future(),
    );
    expect([...files.keys()]).toEqual(["managed-shop.yml"]);
    expect(f?.content).toContain("managed-shop:");
  });
});
