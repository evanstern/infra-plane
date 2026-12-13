// Spec 074 T011: network configuration (IP_NETWORK_FILE, IP_NETWORK) and its wiring. Files are read
// through the injected reader; no proxy, DNS server or host is contacted.

import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";
import {
  buildNetworkWiring,
  demoDeclarationsText,
  fileDeclarations,
} from "../src/network-wiring.js";

const base: Env = {
  IP_PUBLIC_URL: "http://localhost:8080",
  IP_DATABASE_URL: "postgres://ip:ip-db-pass@db.example.internal/ip",
  IP_SESSION_SECRET: "s3cr3t-value-that-is-long-enough-123456",
  IP_OIDC_ISSUER: "https://id.example.internal",
  IP_OIDC_CLIENT_ID: "infra-plane",
  IP_OIDC_CLIENT_SECRET: "client-secret-value",
  IP_OIDC_OPERATOR_GROUP: "ops",
  IP_HYPERVISOR: "fake",
};
const clock = () => new Date("2026-12-12T00:00:00Z");
const FILE = "/etc/infra-plane/network.json";
const withFile = (body: unknown, env: Env = {}) =>
  loadConfig({ ...base, IP_NETWORK_FILE: FILE, ...env }, () => JSON.stringify(body));
const problemsOf = (body: unknown, env: Env = {}): string => {
  try {
    withFile(body, env);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

const traefik = { id: "edge", adapter: "traefik-file", dir: "/srv/traefik/dynamic" };
const pihole = {
  id: "lan",
  adapter: "pihole",
  url: "http://pihole.example.internal",
  passwordEnv: "PIHOLE_APP_PASSWORD",
};

describe("network configuration", () => {
  it("is absent when nothing is set", () => {
    expect(loadConfig(base).network).toBeNull();
  });

  it("parses proxies and DNS instances with defaults", () => {
    const c = withFile(
      { declarations: "/srv/iac/network.yaml", proxies: [traefik], dns: [pihole] },
      { PIHOLE_APP_PASSWORD: "placeholder" },
    );
    expect(c.network).toEqual({
      source: "file",
      file: FILE,
      declarations: "/srv/iac/network.yaml",
      proxies: [
        {
          id: "edge",
          adapter: "traefik-file",
          dir: "/srv/traefik/dynamic",
          transport: "local",
          prefix: "ip-",
        },
      ],
      dns: [{ ...pihole, caFile: null }],
    });
  });

  it("accepts IP_NETWORK=fake and refuses it in production or with a file", () => {
    expect(loadConfig({ ...base, IP_NETWORK: "fake" }).network).toEqual({ source: "fake" });
    expect(() => loadConfig({ ...base, IP_NETWORK: "fake", NODE_ENV: "production" })).toThrow(
      /IP_NETWORK: fake is not allowed/,
    );
    expect(() => loadConfig({ ...base, IP_NETWORK: "fake", IP_NETWORK_FILE: FILE })).toThrow(
      /IP_NETWORK: not allowed together with IP_NETWORK_FILE.*docs\/proxy-routes\.md/,
    );
  });

  it("names the key and the page for each mistake", () => {
    expect(
      problemsOf({ declarations: "x", proxies: [{ id: "edge", adapter: "traefik-file" }] }),
    ).toMatch(/proxies\[0\] "edge": dir is required.*docs\/proxy-routes\.md/);
    expect(problemsOf({ declarations: "x", dns: [{ id: "lan", adapter: "pihole" }] })).toMatch(
      /dns\[0\] "lan": url is required.*docs\/dns-records\.md/,
    );
    expect(
      problemsOf(
        { declarations: "x", dns: [{ ...pihole, passwordFile: "/run/pw" }] },
        { PIHOLE_APP_PASSWORD: "p" },
      ),
    ).toMatch(/set either passwordEnv or passwordFile/);
    expect(problemsOf({ declarations: "x", dns: [pihole] })).toMatch(
      /passwordEnv PIHOLE_APP_PASSWORD is not set/,
    );
    expect(problemsOf({ declarations: "x", proxies: [traefik, traefik] })).toMatch(
      /duplicate instance id/,
    );
    expect(problemsOf({ declarations: "x", proxies: [{ ...traefik, extra: 1 }] })).toMatch(
      /proxies\[0\]/,
    );
    expect(problemsOf({ proxies: [traefik] })).toMatch(/declarations/);
    expect(problemsOf({ declarations: "x" })).toMatch(/at least one proxy or one dns/);
  });

  it("needs a host for the ssh transport, and leaves the host-access lookup to each call", () => {
    const ssh = { ...traefik, transport: "ssh" };
    expect(problemsOf({ declarations: "x", proxies: [ssh] })).toMatch(
      /host is required for transport ssh/,
    );
    // Spec 105 R5: a host that is not in the hosts file is no longer refused at start-up.
    expect(
      withFile({ declarations: "x", proxies: [{ ...ssh, host: "node:pve1" }] }).network,
    ).not.toBeNull();
  });

  it("refuses an ssh proxy at start-up when there is no host access service (spec 105 R6)", () => {
    const config = withFile({
      declarations: "x",
      proxies: [{ ...traefik, transport: "ssh", host: "node:pve1" }],
    });
    expect(() =>
      buildNetworkWiring(config, { store: createMemoryStore(), clock, catalog: () => undefined }),
    ).toThrow(/docs\/proxy-routes\.md/);
  });

  it("refuses a fake adapter in production", () => {
    expect(
      problemsOf(
        { declarations: "x", proxies: [{ id: "edge", adapter: "fake" }] },
        { NODE_ENV: "production" },
      ),
    ).toMatch(/adapter fake is not allowed when NODE_ENV=production/);
  });

  it("is not valid JSON", () => {
    expect(() => loadConfig({ ...base, IP_NETWORK_FILE: FILE }, () => "{")).toThrow(
      /is not valid JSON/,
    );
  });
});

describe("network wiring", () => {
  it("builds nothing without configuration", () => {
    expect(
      buildNetworkWiring(loadConfig(base), {
        store: createMemoryStore(),
        clock,
        catalog: () => undefined,
      }),
    ).toBeNull();
  });

  it("builds the demo instances mapped to the proxy and dns services", async () => {
    const w = buildNetworkWiring(loadConfig({ ...base, IP_NETWORK: "fake" }), {
      store: createMemoryStore(),
      clock,
      catalog: () => undefined,
    });
    expect(w?.service.proxyIds()).toEqual(["edge"]);
    expect(w?.service.dnsIds()).toEqual(["lan"]);
    expect(w?.service.serviceOf("edge")).toBe("proxy");
    expect(w?.service.serviceOf("lan")).toBe("dns");
    expect(JSON.parse(demoDeclarationsText()).routes).toHaveLength(3);
  });

  it("reads a declarations file and reports a hash revision outside a checkout", async () => {
    const d = await fileDeclarations("/nowhere/decl.json", () => "routes: []")();
    expect(d.revision).toMatch(/^sha256:[0-9a-f]{16}$/);
    expect(d.text).toBe("routes: []");
    await expect(
      fileDeclarations("/nowhere/none.json", () => {
        throw new Error("x");
      })(),
    ).rejects.toThrow(/cannot be read/);
  });
});
