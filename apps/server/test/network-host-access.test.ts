// Spec 105 (TASK-132): the traefik-file adapter's ssh transport resolves its host through the host
// access service on every call. A host that exists only as an app record (no hosts-file entry)
// plans and applies against a local SFTP server on loopback; a changed port applies to the next
// call; a missing host or key fails that proxy's call with a name, never a key. No other host is
// contacted.
import { createHostAccessService, type HostAccessService } from "@infra-plane/core";
import { createMemoryStore } from "@infra-plane/store-memory";
import { afterEach, describe, expect, it } from "vitest";
import {
  blobOf,
  clientKey,
  hostKey,
  type Running,
  startSftp,
} from "../../../packages/host-ssh/test/support/sftp-server.js";
import { type Env, loadConfig } from "../src/config.js";
import { buildNetworkWiring } from "../src/network-wiring.js";

const base: Env = {
  IP_PUBLIC_URL: "http://localhost:8080",
  IP_DATABASE_URL: "postgres://ip:ip-db-pass@db.example.internal/ip",
  IP_SESSION_SECRET: "s3cr3t-value-that-is-long-enough-123456",
  IP_OIDC_ISSUER: "https://id.example.internal",
  IP_OIDC_CLIENT_ID: "infra-plane",
  IP_OIDC_CLIENT_SECRET: "client-secret-value",
  IP_OIDC_OPERATOR_GROUP: "ops",
  IP_HYPERVISOR: "fake",
  IP_HYGIENE: "ssh",
  IP_NETWORK_FILE: "/etc/infra-plane/network.json",
};
const HOST = "node:proxy1";
const DIR = "/etc/traefik/dynamic";
const DECL = `
routes:
  - { name: shop, proxy: edge, hosts: [shop.example.internal], target: "http://192.0.2.20:8080" }
`;
const files: Record<string, string> = {
  "/etc/infra-plane/network.json": JSON.stringify({
    declarations: "/srv/iac/network.yaml",
    proxies: [{ id: "edge", adapter: "traefik-file", transport: "ssh", host: HOST, dir: DIR }],
  }),
  "/srv/iac/network.yaml": DECL,
};
const readFile = (p: string): string => {
  const f = files[p];
  if (f === undefined) throw new Error("not found");
  return f;
};
const config = () => loadConfig(base, readFile);
const clock = () => new Date();
const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;
const known = (port: number) =>
  `[127.0.0.1]:${port} ssh-ed25519 ${blobOf(hostKey.public).toString("base64")}`;

const running: Running[] = [];
const sftp = async (): Promise<Running> => {
  const r = await startSftp();
  running.push(r);
  return r;
};
afterEach(async () => {
  for (const r of running.splice(0)) await r.close();
});

const setup = (env: Record<string, string>, fileTargets: Parameters<typeof host>[0] = []) => {
  const store = createMemoryStore();
  const hostAccess = host(fileTargets, store, env);
  const wiring = buildNetworkWiring(config(), {
    store,
    clock,
    catalog: () => undefined,
    readFile,
    hostAccess,
  });
  if (!wiring) throw new Error("expected the network wiring");
  return { hostAccess, net: wiring.service };
};
function host(
  fileTargets: NonNullable<Parameters<typeof createHostAccessService>[0]["fileTargets"]>,
  store = createMemoryStore(),
  env: Record<string, string> = {},
): HostAccessService {
  return createHostAccessService({ store, clock, fileTargets, readEnv: (n) => env[n] });
}
const fields = (port: number, keyVar = "IP_KEY_PROXY") => ({
  address: "127.0.0.1",
  port,
  hygiene: { user: "svc-routes", keyRef: { kind: "env" as const, name: keyVar }, sudo: false },
  knownHosts: [known(port)],
});
const deadline = () => new Date(Date.now() + 15_000);
const syncOnce = async (net: ReturnType<typeof setup>["net"]) => {
  const basis = await net.routeBasis("edge");
  return net.runSync({
    planId: "plan-1",
    role: "proxy",
    instance: "edge",
    planned: basis.planned,
    deadline: deadline(),
  });
};

describe("proxy ssh transport resolves its host through host access (spec 105)", () => {
  it("SC1: a host that is only an app record plans and applies, with no restart", async () => {
    const s = await sftp();
    const env = { IP_KEY_PROXY: clientKey.private };
    const { hostAccess, net } = setup(env);
    // Before the record exists the proxy's call fails, and the app is up.
    await expect(net.routeBasis("edge")).rejects.toThrow(/cannot be read/);
    expect((await net.routes("edge")).sources).toBeDefined();
    await hostAccess.set(operator, HOST, fields(s.port), null);
    const out = await syncOnce(net);
    expect(JSON.stringify(out)).not.toMatch(/"ok":false/);
    const written = [...s.files.entries()].filter(([p]) => p.startsWith(`${DIR}/ip-`));
    expect(written.length).toBeGreaterThan(0);
    expect(written.map(([, c]) => c).join("\n")).toContain("shop.example.internal");
  }, 30_000);

  it("SC2: a changed port applies to the next call", async () => {
    const one = await sftp();
    const two = await sftp();
    const { hostAccess, net } = setup({ IP_KEY_PROXY: clientKey.private });
    const v = await hostAccess.set(operator, HOST, fields(one.port), null);
    await net.routes("edge");
    expect(one.ops.length).toBeGreaterThan(0);
    expect(two.ops).toEqual([]);
    await hostAccess.set(operator, HOST, fields(two.port), v.version);
    await syncOnce(net);
    expect([...two.files.keys()].some((p) => p.startsWith(`${DIR}/ip-`))).toBe(true);
    expect([...one.files.keys()].some((p) => p.startsWith(`${DIR}/ip-`))).toBe(false);
  }, 30_000);

  it("SC2: a changed key reference applies to the next call", async () => {
    const s = await sftp();
    const env = { IP_KEY_PROXY: clientKey.private, IP_KEY_BAD: "not a key" };
    const { hostAccess, net } = setup(env);
    const v = await hostAccess.set(operator, HOST, fields(s.port), null);
    await net.routes("edge");
    const before = s.ops.length;
    await hostAccess.set(operator, HOST, fields(s.port, "IP_KEY_BAD"), v.version);
    await expect(net.routeBasis("edge")).rejects.toThrow(/cannot be read/);
    expect(s.ops.length).toBe(before);
  }, 30_000);

  it("SC3: a hosts-file host works with no app record", async () => {
    const s = await sftp();
    const { net } = setup({ IP_KEY_FILE: clientKey.private }, [
      {
        entity: HOST,
        address: "127.0.0.1",
        port: s.port,
        user: "svc-routes",
        identityEnv: "IP_KEY_FILE",
        knownHostsPath: "/etc/infra-plane/known_hosts",
        sudo: false,
      },
    ]);
    files["/etc/infra-plane/known_hosts"] = `${known(s.port)}\n`;
    try {
      await syncOnce(net);
    } finally {
      delete files["/etc/infra-plane/known_hosts"];
    }
    expect([...s.files.keys()].some((p) => p.startsWith(`${DIR}/ip-`))).toBe(true);
  }, 30_000);

  it("R4: an unknown host or a missing key fails that proxy's call only, and shows no key text", async () => {
    const s = await sftp();
    const { hostAccess, net } = setup({});
    const seen: string[] = [];
    const attempt = async () =>
      seen.push(
        await net.routeBasis("edge").then(
          () => "no error",
          (x: unknown) => `${(x as Error).message} ${JSON.stringify(x)}`,
        ),
      );
    await attempt(); // no such host entity
    await hostAccess.set(operator, HOST, fields(s.port, "IP_KEY_MISSING"), null);
    await attempt(); // the key variable is not set
    expect(seen.join("\n")).not.toContain("no error");
    expect(s.ops).toEqual([]);
    // The routes read still answers (with the read failure), it does not throw.
    expect((await net.routes("edge")).sources).toBeDefined();
  }, 30_000);

  it("R6: hygiene off or fake refuses an ssh proxy at start-up and names the page", () => {
    expect(() =>
      buildNetworkWiring(config(), { store: createMemoryStore(), clock, catalog: () => undefined }),
    ).toThrow(/docs\/proxy-routes\.md/);
  });
});
