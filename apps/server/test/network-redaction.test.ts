// Spec 074 T010 (FR-009): a credential given to the Pi-hole adapter (env name or file) or to the
// ssh file transport (key text) appears nowhere an operator, an agent or a log could see it: not in
// plans' previews, the stored records, errors, operation results or console output. Secrets are
// built at run time. No host is contacted: the Pi-hole is an injected fetch, ssh is an injected
// SFTP opener, the store is in memory.
import { randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createNetworkService,
  invokeOperation,
  type NetworkService,
  type OperationServices,
  operationRegistry,
} from "@infra-plane/core";
import { createPiholeDns } from "@infra-plane/dns-pihole";
import { createSshManagedDir } from "@infra-plane/host-ssh";
import { createTraefikFileProxy } from "@infra-plane/proxy-traefik-file";
import { createMemoryStore } from "@infra-plane/store-memory";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const secret = (tag: string): string => `${tag}-${randomBytes(12).toString("hex")}`;
const PASSWORD = secret("pw");
const KEY = `${secret("key")}\n${secret("body")}`;

const ROUTES = `
routes:
  - { name: shop, proxy: edge, hosts: [shop.example.internal], target: "http://192.0.2.20:8080" }
`;
const DECL_DNS = `
records:
  - { name: shop.example.internal, dns: lan, type: A, value: 192.0.2.30 }
  - { name: www.example.internal, dns: lan, type: CNAME, value: shop.example.internal }
`;

/** A Pi-hole as an injected fetch. Every error body echoes the password it was sent, as a hostile server might. */
const fakePihole = (accept: string) => {
  const hosts: string[] = [];
  const cnames: string[] = [];
  const doFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input.toString());
    const method = init?.method ?? "GET";
    const sent = String(init?.body ?? "");
    const json = (status: number, body?: unknown) =>
      new Response(body === undefined ? null : JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      });
    if (url.pathname === "/api/auth" && method === "POST") {
      const pw = (JSON.parse(sent || "{}") as { password?: string }).password;
      return pw === accept
        ? json(200, { session: { valid: true, sid: "sid-1", validity: 300 } })
        : json(401, { error: { key: "unauthorized", message: `bad password ${pw}` } });
    }
    if (url.pathname === "/api/auth") return json(204);
    const m = /^\/api\/config\/dns\/(hosts|cnameRecords)(?:\/(.+))?$/.exec(url.pathname);
    if (!m) return json(404, {});
    const list = m[1] === "hosts" ? hosts : cnames;
    const key = m[1] === "hosts" ? "hosts" : "cnameRecords";
    const entry = m[2] ? decodeURIComponent(m[2]) : null;
    if (method === "GET") return json(200, { config: { dns: { [key]: list } } });
    if (method === "PUT" && entry) {
      list.push(entry);
      return json(201, {});
    }
    return json(404, { error: { message: `echo ${accept}` } });
  }) as typeof fetch;
  return doFetch;
};

const sinks: string[] = [];
beforeEach(() => {
  sinks.length = 0;
  for (const name of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, name).mockImplementation((...a: unknown[]) => {
      sinks.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "));
    });
  }
  for (const stream of [process.stdout, process.stderr]) {
    vi.spyOn(stream, "write").mockImplementation(((c: unknown) => {
      sinks.push(String(c));
      return true;
    }) as never);
  }
});
afterEach(() => {
  vi.restoreAllMocks();
});

const asText = (v: unknown): string => (typeof v === "string" ? v : JSON.stringify(v));

const dump = async (store: ReturnType<typeof createMemoryStore>): Promise<string> => {
  const out: unknown[] = [];
  for (const type of ["network-sync", "dns-managed"] as const) {
    out.push((await store.export(type, null)).items);
  }
  return asText(out);
};

describe("credentials never leave the adapters (FR-009)", () => {
  it("the Pi-hole password, by env name or by file, appears nowhere", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ip-redact-"));
    try {
      const file = join(dir, "pw");
      await writeFile(file, `${PASSWORD}\n`);
      const seen: string[] = [];
      for (const how of ["env", "file", "wrong"] as const) {
        const store = createMemoryStore();
        const dns = createPiholeDns({
          id: "lan",
          url: "http://pihole.example.internal",
          fetch: fakePihole(PASSWORD),
          ...(how === "file"
            ? { passwordFile: file }
            : {
                passwordEnv: "PIHOLE_REDACT_PW",
                env: { PIHOLE_REDACT_PW: how === "env" ? PASSWORD : secret("other") },
              }),
        });
        const net: NetworkService = createNetworkService({
          store,
          proxies: [],
          dns: [{ port: dns, service: null }],
          declarations: async () => ({ text: DECL_DNS, file: "network.yml", revision: "r1" }),
          resolver: { placementHost: async () => null, addressOf: () => null },
        });
        const rows = await net.records("lan");
        seen.push(asText(rows));
        const services = {
          audit: { record: async (i: unknown) => i },
          network: net,
        } as unknown as OperationServices;
        const op = await invokeOperation(
          operationRegistry,
          "list_dns_records",
          {},
          {
            services,
            actor: { kind: "agent", keyId: "k" } as never,
            surface: "mcp",
          },
        );
        seen.push(asText(op));
        if (how !== "wrong") {
          const basis = await net.recordBasis("lan");
          seen.push(asText(basis));
          const done = await net.runSync({
            planId: "plan-1",
            role: "dns",
            instance: "lan",
            planned: basis.planned,
            deadline: new Date(Date.now() + 10_000),
          });
          seen.push(asText(done));
          expect(asText(done)).not.toMatch(/"ok":false/);
        } else {
          const err = await net.recordBasis("lan").then(
            () => "no error",
            (e: unknown) => `${(e as Error).name}: ${(e as Error).message} ${asText(e)}`,
          );
          seen.push(err);
        }
        seen.push(await dump(store));
      }
      const everything = [...seen, ...sinks].join("\n");
      expect(everything).not.toContain(PASSWORD);
      expect(everything.length).toBeGreaterThan(100);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("the ssh key text appears nowhere, even when the ssh library's own error carries it", async () => {
    const store = createMemoryStore();
    const transport = createSshManagedDir({
      target: {
        address: "proxy.example.internal",
        port: 22,
        user: "deploy",
        privateKey: KEY,
        knownHostsPath: "/nonexistent/known_hosts",
      },
      dir: "/etc/traefik/dynamic",
      prefix: "ip-",
      readFile: () => "proxy.example.internal ssh-ed25519 AAAA",
      openSftp: async (req) => {
        // A hostile library error: the message and a field both hold the key.
        const e = new Error(`handshake failed with key ${KEY}`) as Error & { key?: string };
        e.key = JSON.stringify(req);
        throw e;
      },
    });
    const proxy = createTraefikFileProxy({ id: "edge", transport });
    const net = createNetworkService({
      store,
      proxies: [{ port: proxy, service: null }],
      dns: [],
      declarations: async () => ({ text: ROUTES, file: "network.yml", revision: "r1" }),
      resolver: { placementHost: async () => null, addressOf: () => null },
    });
    const seen: string[] = [];
    seen.push(asText(await net.routes("edge")));
    seen.push(
      await net.routeBasis("edge").then(
        () => "no error",
        (e: unknown) => `${(e as Error).name}: ${(e as Error).message} ${asText(e)}`,
      ),
    );
    const services = {
      audit: { record: async (i: unknown) => i },
      network: net,
    } as unknown as OperationServices;
    seen.push(
      asText(
        await invokeOperation(
          operationRegistry,
          "list_routes",
          {},
          {
            services,
            actor: { kind: "agent", keyId: "k" } as never,
            surface: "mcp",
          },
        ),
      ),
    );
    seen.push(await dump(store));
    const everything = [...seen, ...sinks].join("\n");
    for (const part of KEY.split("\n")) expect(everything).not.toContain(part);
    expect(everything).toMatch(/unreachable|auth|refused|timeout|unparseable/);
  });

  it("spec 105: a key read through host access appears nowhere, even when ssh2 rejects it", async () => {
    const { createHostAccessService } = await import("@infra-plane/core");
    const { buildNetworkWiring } = await import("../src/network-wiring.js");
    const { loadConfig } = await import("../src/config.js");
    const store = createMemoryStore();
    const hostAccess = createHostAccessService({
      store,
      clock: () => new Date(),
      readEnv: (n) => (n === "IP_KEY_PROXY" ? KEY : undefined),
    });
    await hostAccess.set(
      { kind: "operator", subject: "op-1", issuer: "https://idp.test" },
      "node:proxy1",
      {
        address: "127.0.0.1",
        port: 9,
        hygiene: { user: "deploy", keyRef: { kind: "env", name: "IP_KEY_PROXY" }, sudo: false },
        knownHosts: [`[127.0.0.1]:9 ssh-ed25519 ${"A".repeat(60)}`],
      },
      null,
    );
    const files: Record<string, string> = {
      "/n.json": JSON.stringify({
        declarations: "/d.yml",
        proxies: [
          {
            id: "edge",
            adapter: "traefik-file",
            transport: "ssh",
            host: "node:proxy1",
            dir: "/etc/traefik/dynamic",
          },
        ],
      }),
      "/d.yml": ROUTES,
    };
    const readFile = (p: string) => files[p] ?? "";
    const wiring = buildNetworkWiring(
      loadConfig(
        {
          IP_PUBLIC_URL: "http://localhost:8080",
          IP_DATABASE_URL: "postgres://ip:ip-db-pass@db.example.internal/ip",
          IP_SESSION_SECRET: "s3cr3t-value-that-is-long-enough-123456",
          IP_OIDC_ISSUER: "https://id.example.internal",
          IP_OIDC_CLIENT_ID: "infra-plane",
          IP_OIDC_CLIENT_SECRET: "client-secret-value",
          IP_OIDC_OPERATOR_GROUP: "ops",
          IP_HYPERVISOR: "fake",
          IP_HYGIENE: "ssh",
          IP_NETWORK_FILE: "/n.json",
        },
        readFile,
      ),
      { store, clock: () => new Date(), catalog: () => undefined, readFile, hostAccess },
    );
    const net = wiring?.service;
    if (!net) throw new Error("expected the wiring");
    const seen: string[] = [asText(await net.routes("edge"))];
    seen.push(
      await net.routeBasis("edge").then(
        () => "no error",
        (e: unknown) => `${(e as Error).name}: ${(e as Error).message} ${asText(e)}`,
      ),
    );
    seen.push(await dump(store));
    seen.push(asText((await store.export("host-access", null)).items));
    const everything = [...seen, ...sinks].join("\n");
    for (const part of KEY.split("\n")) expect(everything).not.toContain(part);
    expect(everything).toMatch(/unreachable|auth|refused|timeout|unparseable|cannot be read/);
  });
});
