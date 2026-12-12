// Spec 045 T013: health configuration (IP_HEALTH_SOURCES_FILE, IP_HEALTH, IP_HEALTH_POLL_SECONDS)
// and its wiring into the health service, the operations and the Q&A sources. The file is read
// through the injected reader; no monitor is ever contacted.
import { createAuditService, createInventoryService } from "@infra-plane/core";
import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { buildDomainServices } from "../src/app.js";
import { ConfigError, type Env, loadConfig } from "../src/config.js";
import { buildHealth } from "../src/health-wiring.js";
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

const FILE = "/etc/infra-plane/health-sources.json";
const withSources = (sources: unknown, env: Env = {}) =>
  loadConfig({ ...base, IP_HEALTH_SOURCES_FILE: FILE, ...env }, () => JSON.stringify(sources));
const problemsOf = (sources: unknown, env: Env = {}): string => {
  try {
    withSources(sources, env);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

const gatus = {
  name: "status-example",
  kind: "gatus",
  url: "http://gatus.example.internal:8080",
  usernameEnv: "IP_TEST_GATUS_USER",
  passwordEnv: "IP_TEST_GATUS_PASS",
};
const beszel = {
  name: "metrics-example",
  kind: "beszel",
  url: "http://beszel.example.internal:8090",
  identityEnv: "IP_TEST_BESZEL_ID",
  passwordEnv: "IP_TEST_BESZEL_PASS",
};
const creds: Env = {
  IP_TEST_GATUS_USER: "gatus-user-value",
  IP_TEST_GATUS_PASS: "gatus-pass-value",
  IP_TEST_BESZEL_ID: "beszel-id-value",
  IP_TEST_BESZEL_PASS: "beszel-pass-value",
};

describe("health configuration", () => {
  it("is absent when nothing is set", () => {
    expect(loadConfig(base).health).toBeNull();
  });

  it("parses a sources file; the config holds variable names, never credentials", () => {
    const c = withSources(
      [
        { ...gatus, placement: { group: "vm", name: "ignore" }, thresholds: { downAfter: 5 } },
        beszel,
      ],
      creds,
    );
    expect(c.health?.source).toBe("file");
    if (c.health?.source !== "file") throw new Error("unreachable");
    expect(c.health.sources.map((s) => s.name)).toEqual(["status-example", "metrics-example"]);
    expect(c.health.sources[0]).toMatchObject({ placement: { group: "vm" } });
    expect(c.health.pollSeconds).toBe(60);
    const text = JSON.stringify(c);
    for (const v of Object.values(creds)) expect(text).not.toContain(v);
  });

  it("refuses an unknown kind and duplicate names, naming the source", () => {
    expect(
      problemsOf([{ name: "mon-a", kind: "nagios", url: "http://x.example.internal" }]),
    ).toMatch(/"mon-a".*kind/);
    const dup = problemsOf([gatus, { ...gatus }], creds);
    expect(dup).toContain('[1] "status-example": duplicate source name');
  });

  it("refuses a source without a usable url, kind fake in a file, and incomplete credentials", () => {
    expect(problemsOf([{ name: "a", kind: "gatus" }])).toContain("url is required");
    expect(problemsOf([{ name: "a", kind: "gatus", url: "ftp://x" }])).toContain(
      "url must be an http(s) URL",
    );
    expect(problemsOf([{ name: "a", kind: "fake" }])).toContain("IP_HEALTH=fake");
    expect(problemsOf([{ ...beszel, passwordEnv: undefined }], creds)).toContain(
      "identityEnv and passwordEnv must be set together",
    );
    expect(problemsOf([{ ...gatus, passwordEnv: undefined }], creds)).toContain(
      "usernameEnv and passwordEnv must be set together",
    );
  });

  it("refuses an env variable that is not set, by variable name only", () => {
    const p = problemsOf([gatus, beszel], { IP_TEST_GATUS_USER: "u" });
    expect(p).toContain("passwordEnv IP_TEST_GATUS_PASS is not set");
    expect(p).toContain("identityEnv IP_TEST_BESZEL_ID is not set");
    expect(p).toContain("passwordEnv IP_TEST_BESZEL_PASS is not set");
    expect(p).not.toContain("gatus-user-value");
  });

  it("refuses a file that is empty, not JSON or unreadable", () => {
    expect(problemsOf([])).toContain("must list at least one source");
    expect(() => loadConfig({ ...base, IP_HEALTH_SOURCES_FILE: FILE }, () => "{nope")).toThrow(
      /not valid JSON/,
    );
    expect(() =>
      loadConfig({ ...base, IP_HEALTH_SOURCES_FILE: FILE }, () => {
        throw new Error("EACCES");
      }),
    ).toThrow(/cannot be read/);
  });

  it("IP_HEALTH=fake selects the demo sources; with the file or in production it is refused", () => {
    expect(loadConfig({ ...base, IP_HEALTH: "fake" }).health).toEqual({
      source: "fake",
      pollSeconds: 60,
    });
    expect(() =>
      loadConfig({ ...base, IP_HEALTH: "fake", IP_HEALTH_SOURCES_FILE: FILE }, () => "[]"),
    ).toThrow(/choose one/);
    expect(() => loadConfig({ ...base, IP_HEALTH: "fake", NODE_ENV: "production" })).toThrow(
      /not allowed/,
    );
    expect(() => loadConfig({ ...base, IP_HEALTH: "gatus" })).toThrow(/must be "fake"/);
  });

  it("IP_HEALTH_POLL_SECONDS is bounded", () => {
    expect(
      loadConfig({ ...base, IP_HEALTH: "fake", IP_HEALTH_POLL_SECONDS: "120" }).health?.pollSeconds,
    ).toBe(120);
    expect(() => loadConfig({ ...base, IP_HEALTH: "fake", IP_HEALTH_POLL_SECONDS: "1" })).toThrow(
      /5 to 3600/,
    );
  });
});

describe("health wiring", () => {
  const clock = () => new Date();

  it("builds nothing when neither a health source nor a runtime is configured", () => {
    expect(buildHealth(loadConfig(base), { clock })).toBeNull();
  });

  it("a runtime alone gives a service with no sources (D16)", async () => {
    const config = loadConfig({ ...base, IP_RUNTIME: "fake" });
    const runtime = buildRuntime(config, { clock })?.inventory;
    const built = buildHealth(config, { clock, ...(runtime ? { runtime } : {}) });
    expect(built).not.toBeNull();
    await runtime?.refreshNow();
    await built?.service.refreshNow();
    const report = built?.service.report();
    expect(report?.sources.every((s) => s.name.startsWith("runtime:"))).toBe(true);
    expect(built?.fakes.checks).toHaveLength(0);
  });

  it("IP_HEALTH=fake places the demo checks on the fake VMs and runtime stacks", async () => {
    const config = loadConfig({ ...base, IP_HEALTH: "fake", IP_RUNTIME: "fake" });
    const runtime = buildRuntime(config, { clock })?.inventory;
    const hv = createFakeHypervisor();
    const inventory = createInventoryService(hv, { clock });
    await inventory.refreshNow();
    await runtime?.refreshNow();
    const built = buildHealth(config, { clock, vms: inventory, ...(runtime ? { runtime } : {}) });
    await built?.service.refreshNow();
    const report = built?.service.report();
    expect(report?.sources.map((s) => s.name)).toEqual(
      expect.arrayContaining(["demo-checks", "demo-metrics"]),
    );
    const entities = new Set(report?.checks.map((c) => c.entity));
    expect(entities.has("stack:docker-example-01/shop")).toBe(true);
    expect([...entities].some((e) => e?.startsWith("vm:"))).toBe(true);
    expect(built?.fakes.checks).toHaveLength(1);
    expect(built?.fakes.metrics).toHaveLength(1);
  });

  it("a sources file builds one adapter per source, reading credentials from the environment", () => {
    const config = withSources([gatus, beszel], creds);
    const built = buildHealth(config, { clock, env: creds });
    const names = built?.service.report().sources.map((s) => s.name);
    expect(names).toEqual(["status-example", "metrics-example"]);
  });

  it("an unset variable at build time refuses by variable name only", () => {
    const config = withSources([gatus, beszel], creds);
    expect(() =>
      buildHealth(config, { clock, env: { ...creds, IP_TEST_BESZEL_PASS: "" } }),
    ).toThrow(/IP_TEST_BESZEL_PASS/);
    try {
      buildHealth(config, { clock, env: { ...creds, IP_TEST_BESZEL_PASS: "" } });
    } catch (err) {
      expect(String(err)).not.toContain("beszel-id-value");
    }
  });

  it("feeds the Q&A sources a live health source; absent without a service", async () => {
    const config = loadConfig({ ...base, IP_HEALTH: "fake" });
    const built = buildHealth(config, { clock });
    if (!built) throw new Error("no health");
    const hv = createFakeHypervisor();
    const withHealth = buildQaPorts(config, hv, undefined, undefined, undefined, built.service);
    expect(withHealth.sources.map((s) => s.name)).toEqual(["hypervisor", "health"]);
    expect(withHealth.sources[1]?.capabilities().kind).toBe("live");
    expect(buildQaPorts(loadConfig(base), hv).sources.map((s) => s.name)).toEqual(["hypervisor"]);
  });

  it("buildDomainServices returns the health service when a source or a runtime is configured", () => {
    const store = createMemoryStore();
    const hv = createFakeHypervisor();
    const deps = {
      store,
      hypervisor: hv,
      audit: createAuditService(store, clock),
      clock,
    };
    expect(buildDomainServices({ ...deps, config: loadConfig(base) }).health).toBeNull();
    expect(
      buildDomainServices({ ...deps, config: loadConfig({ ...base, IP_HEALTH: "fake" }) }).health,
    ).not.toBeNull();
    expect(
      buildDomainServices({ ...deps, config: loadConfig({ ...base, IP_RUNTIME: "fake" }) }).health,
    ).not.toBeNull();
  });
});
