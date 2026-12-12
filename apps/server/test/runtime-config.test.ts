// Spec 044 T014: runtime configuration (IP_RUNTIME_HOSTS_FILE, IP_RUNTIME) and its wiring into the
// inventory, the gate and the Q&A sources. The file is read through the injected reader; no host
// is ever contacted.
import { createAuditService } from "@infra-plane/core";
import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { buildDomainServices } from "../src/app.js";
import { ConfigError, type Env, loadConfig } from "../src/config.js";
import { buildQaPorts } from "../src/qa-wiring.js";
import { buildRuntime } from "../src/runtime-wiring.js";

const base: Env = {
  IP_PUBLIC_URL: "http://localhost:8080",
  IP_DATABASE_URL: "postgres://ip:ip-db-pass@db.example.internal/ip",
  IP_SESSION_SECRET: "s3cr3t-value-that-is-long-enough-123456",
  IP_OIDC_ISSUER: "https://id.example.internal",
  IP_OIDC_CLIENT_ID: "infra-plane",
  IP_OIDC_CLIENT_SECRET: "client-secret-value",
  IP_OIDC_OPERATOR_GROUP: "ops",
  IP_HYPERVISOR: "fake",
  // The app-docs source is on by default (spec 096); these cases count the sources.
  IP_APP_DOCS: "off",
};

const FILE = "/etc/infra-plane/runtime-hosts.json";
const withHosts = (hosts: unknown, env: Env = {}) =>
  loadConfig({ ...base, IP_RUNTIME_HOSTS_FILE: FILE, ...env }, () => JSON.stringify(hosts));
const problemsOf = (hosts: unknown, env: Env = {}): string => {
  try {
    withHosts(hosts, env);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

describe("runtime configuration", () => {
  it("is absent when nothing is set", () => {
    expect(loadConfig(base).runtime).toBeNull();
  });

  it("parses a hosts file: docker with token env and mTLS files, and a placed fake host", () => {
    const c = withHosts(
      [
        {
          name: "docker-example-01",
          kind: "docker",
          url: "https://relay.example.internal:2376",
          vmid: 9001,
          tokenEnv: "IP_TEST_RELAY_TOKEN",
          caFile: "/pki/ca.pem",
          certFile: "/pki/cert.pem",
          keyFile: "/pki/key.pem",
        },
        { name: "fake-example-01", kind: "fake" },
      ],
      { IP_TEST_RELAY_TOKEN: "t0ken-value" },
    );
    expect(c.runtime?.source).toBe("file");
    if (c.runtime?.source !== "file") throw new Error("unreachable");
    expect(c.runtime.hosts.map((h) => h.name)).toEqual(["docker-example-01", "fake-example-01"]);
    expect(c.runtime.hosts[0]).toMatchObject({ vmid: 9001, tokenEnv: "IP_TEST_RELAY_TOKEN" });
    expect(c.runtime.pollSeconds).toBe(30);
    // The config holds the variable's name, never the token.
    expect(JSON.stringify(c)).not.toContain("t0ken-value");
  });

  it("refuses an unknown kind and duplicate names, naming the host", () => {
    expect(problemsOf([{ name: "a", kind: "podman", url: "http://x.example.internal" }])).toMatch(
      /kind: must be "docker" or "fake"/,
    );
    const dup = problemsOf([
      { name: "a", kind: "fake" },
      { name: "a", kind: "fake" },
    ]);
    expect(dup).toContain('[1] "a": duplicate host name');
  });

  it("refuses a docker host without a usable url, a lone cert or key, and unknown keys", () => {
    expect(problemsOf([{ name: "a", kind: "docker" }])).toContain(
      "url is required for kind docker",
    );
    expect(problemsOf([{ name: "a", kind: "docker", url: "ftp://x" }])).toContain(
      "url must be an http(s) URL",
    );
    expect(
      problemsOf([{ name: "a", kind: "docker", url: "http://x.example.internal", certFile: "/c" }]),
    ).toContain("certFile and keyFile must be set together");
    // There is no capability toggle in the file (D8).
    expect(
      problemsOf([
        { name: "a", kind: "docker", url: "http://x.example.internal", without: ["logs"] },
      ]),
    ).toMatch(/without/);
  });

  it("refuses a tokenEnv that is not set, naming the variable and never a value", () => {
    const p = problemsOf([
      {
        name: "a",
        kind: "docker",
        url: "http://x.example.internal",
        tokenEnv: "IP_TEST_MISSING_TOKEN",
      },
    ]);
    expect(p).toContain("tokenEnv IP_TEST_MISSING_TOKEN is not set");
  });

  it("refuses a file that is empty, not JSON or unreadable", () => {
    expect(problemsOf([])).toContain("must list at least one host");
    expect(() => loadConfig({ ...base, IP_RUNTIME_HOSTS_FILE: FILE }, () => "{nope")).toThrow(
      /not valid JSON/,
    );
    expect(() =>
      loadConfig({ ...base, IP_RUNTIME_HOSTS_FILE: FILE }, () => {
        throw new Error("EACCES");
      }),
    ).toThrow(/cannot be read/);
  });

  it("IP_RUNTIME=fake selects the demo hosts; with the file it is an error; in production it is refused", () => {
    expect(loadConfig({ ...base, IP_RUNTIME: "fake" }).runtime).toEqual({
      source: "fake",
      pollSeconds: 30,
    });
    expect(() =>
      loadConfig({ ...base, IP_RUNTIME: "fake", IP_RUNTIME_HOSTS_FILE: FILE }, () => "[]"),
    ).toThrow(/choose one/);
    expect(() => loadConfig({ ...base, IP_RUNTIME: "fake", NODE_ENV: "production" })).toThrow(
      /not allowed/,
    );
    expect(() => loadConfig({ ...base, IP_RUNTIME: "docker" })).toThrow(/must be "fake"/);
  });

  it("IP_RUNTIME_POLL_SECONDS is bounded", () => {
    expect(
      loadConfig({ ...base, IP_RUNTIME: "fake", IP_RUNTIME_POLL_SECONDS: "60" }).runtime
        ?.pollSeconds,
    ).toBe(60);
    expect(() => loadConfig({ ...base, IP_RUNTIME: "fake", IP_RUNTIME_POLL_SECONDS: "1" })).toThrow(
      /5 to 3600/,
    );
  });
});

describe("runtime wiring", () => {
  const clock = () => new Date();

  it("builds nothing when no runtime is configured", () => {
    expect(buildRuntime(loadConfig(base), { clock })).toBeNull();
  });

  it("IP_RUNTIME=fake builds the demo hosts placed on the fake hypervisor's VMs", async () => {
    const built = buildRuntime(loadConfig({ ...base, IP_RUNTIME: "fake" }), { clock });
    expect(built).not.toBeNull();
    await built?.inventory.refreshNow();
    const hosts = built?.inventory.hosts() ?? [];
    expect(hosts.map((h) => [h.name, h.vmid])).toEqual([
      ["docker-example-01", 9001],
      ["docker-example-02", 9002],
    ]);
    expect(built?.fakes).toHaveLength(2);
    const vmids = (await createFakeHypervisor().listVms()).map((v) => v.ref.vmid);
    for (const h of hosts) expect(vmids).toContain(h.vmid);
  });

  it("a hosts file builds one adapter per host, reading the token from its environment variable", () => {
    const seen: string[] = [];
    const config = withHosts(
      [
        {
          name: "docker-example-01",
          kind: "docker",
          url: "http://relay.example.internal:2375",
          tokenEnv: "IP_TEST_RELAY_TOKEN",
          caFile: "/pki/ca.pem",
        },
        { name: "fake-example-01", kind: "fake", vmid: 9002 },
      ],
      { IP_TEST_RELAY_TOKEN: "t0ken-value" },
    );
    const built = buildRuntime(config, {
      clock,
      env: { IP_TEST_RELAY_TOKEN: "t0ken-value" },
      readFile: (p) => {
        seen.push(p);
        return "PEM";
      },
    });
    const entries = built?.inventory.runtimes();
    expect([...(entries?.keys() ?? [])]).toEqual(["docker-example-01", "fake-example-01"]);
    expect(entries?.get("docker-example-01")?.port.kind).toBe("docker");
    expect(entries?.get("fake-example-01")?.vmid).toBe(9002);
    expect(seen).toEqual(["/pki/ca.pem"]);
    expect(built?.fakes).toHaveLength(1);
  });

  it("feeds the gate (runtimes) and the Q&A sources (a live runtime source); absent without it", async () => {
    const config = loadConfig({ ...base, IP_RUNTIME: "fake" });
    const built = buildRuntime(config, { clock });
    const runtime = built?.inventory;
    if (!runtime) throw new Error("no runtime");
    expect([...runtime.runtimes().keys()]).toEqual(["docker-example-01", "docker-example-02"]);
    const hv = createFakeHypervisor();
    const withRuntime = buildQaPorts(config, hv, undefined, undefined, runtime);
    expect(withRuntime.sources.map((s) => s.name)).toEqual(["hypervisor", "runtime"]);
    expect(withRuntime.sources[1]?.capabilities().kind).toBe("live");
    expect(buildQaPorts(loadConfig(base), hv).sources.map((s) => s.name)).toEqual(["hypervisor"]);
    // The gate gets the map: a workload plan for a configured host is built.
    const store = createMemoryStore();
    const domain = buildDomainServices({
      config,
      store,
      hypervisor: hv,
      audit: createAuditService(store, clock),
      clock,
      runtime,
    });
    expect(domain.runtime).toBe(runtime);
    await runtime.refreshNow();
    const plan = await domain.gate.planChange(
      { actor: { kind: "agent", keyId: "k1" }, surface: "mcp" },
      { action: "workload.restart", host: "docker-example-01", workloadId: "demo-shop-web" },
    );
    expect(plan.target).toMatchObject({ kind: "workload", host: "docker-example-01" });
    // Without a runtime the same call is refused as an unknown host.
    const bare = buildDomainServices({
      config: loadConfig(base),
      store,
      hypervisor: hv,
      audit: createAuditService(store, clock),
      clock,
    });
    expect(bare.runtime).toBeNull();
  });
});
