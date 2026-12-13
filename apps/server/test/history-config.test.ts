// Spec 130: IP_HISTORY and IP_HISTORY_ROLLUP_DAYS, and the instances they build.
import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";
import { buildHistory } from "../src/metrics-history-wiring.js";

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
const HEALTH_FILE = "/etc/infra-plane/health.json";
const HEALTH = JSON.stringify([
  {
    name: "beszel-example",
    kind: "beszel",
    url: "http://beszel.example.internal:8090",
    identityEnv: "IP_TEST_BESZEL_IDENTITY",
    passwordEnv: "IP_TEST_BESZEL_PASSWORD",
  },
]);
const creds: Env = {
  IP_TEST_BESZEL_IDENTITY: "monitor@example.internal",
  IP_TEST_BESZEL_PASSWORD: `p-${"x".repeat(12)}`,
};
const load = (env: Env) =>
  loadConfig({ ...base, IP_HEALTH_SOURCES_FILE: HEALTH_FILE, ...creds, ...env }, (f) => {
    if (f === HEALTH_FILE) return HEALTH;
    throw new Error("unexpected file");
  });
const problems = (env: Env): string => {
  try {
    load(env);
  } catch (e) {
    if (e instanceof ConfigError) return e.problems.join("\n");
    throw e;
  }
  throw new Error("expected ConfigError");
};

describe("IP_HISTORY", () => {
  it("is empty by default, with 42 days of rollup", () => {
    expect(load({}).metricsHistory).toEqual({ instances: [], rollupDays: 42 });
  });

  it("reads the short form: each word is a kind and a name", () => {
    expect(load({ IP_HISTORY: "hypervisor, beszel,rollup" }).metricsHistory.instances).toEqual([
      { name: "hypervisor", kind: "hypervisor" },
      { name: "beszel", kind: "beszel" },
      { name: "rollup", kind: "rollup" },
    ]);
  });

  it("reads a JSON list with names and a beszel source", () => {
    const c = load({
      IP_HISTORY: JSON.stringify([
        { name: "pve", kind: "hypervisor" },
        { name: "bz", kind: "beszel", source: "beszel-example" },
      ]),
      IP_HISTORY_ROLLUP_DAYS: "60",
    });
    expect(c.metricsHistory.instances.map((i) => [i.name, i.kind])).toEqual([
      ["pve", "hypervisor"],
      ["bz", "beszel"],
    ]);
    expect(c.metricsHistory.rollupDays).toBe(60);
  });

  it("refuses what cannot work, naming the variable and never a credential", () => {
    expect(problems({ IP_HISTORY: "nope" })).toMatch(/IP_HISTORY: .*kind must be one of/);
    expect(problems({ IP_HISTORY: "rollup,rollup" })).toMatch(/duplicate instance name/);
    expect(problems({ IP_HISTORY: "[" })).toMatch(/IP_HISTORY: is not valid JSON/);
    expect(
      problems({ IP_HISTORY: JSON.stringify([{ name: "bz", kind: "beszel", source: "other" }]) }),
    ).toMatch(/not a beszel source/);
    expect(problems({ IP_HISTORY: "fake", NODE_ENV: "production" })).toMatch(
      /not allowed when NODE_ENV=production/,
    );
    expect(problems({ IP_HISTORY_ROLLUP_DAYS: "0" })).toMatch(/IP_HISTORY_ROLLUP_DAYS/);
    expect(problems({ IP_HISTORY: "beszel", IP_HISTORY_ROLLUP_DAYS: "x" })).not.toContain(
      creds.IP_TEST_BESZEL_PASSWORD as string,
    );
  });

  it("refuses beszel when no beszel health source exists", () => {
    expect(() => loadConfig({ ...base, IP_HISTORY: "beszel" })).toThrow(/needs a beszel source/);
  });
});

describe("buildHistory", () => {
  const options = (learned: boolean) => ({
    clock: () => new Date("2026-12-11T10:00:00.000Z"),
    store: createMemoryStore(),
    hypervisor: createFakeHypervisor(),
    timeline: { list: async () => ({ events: [], nextCursor: null, unreachable: [] }) },
    env: creds,
    learned,
  });

  it("builds nothing without instances and without a learned detector", () => {
    expect(buildHistory(load({}), options(false))).toBeNull();
  });

  it("falls back to the rollup alone when a learned detector exists and nothing is configured", () => {
    const built = buildHistory(load({}), options(true));
    expect(built?.router.instances.map((i) => i.kind)).toEqual(["rollup"]);
    expect(built?.rollup?.retentionDays).toBe(42);
  });

  it("builds the configured instances in the router's order", () => {
    const built = buildHistory(
      load({ IP_HISTORY: "rollup,beszel,hypervisor", IP_HISTORY_ROLLUP_DAYS: "30" }),
      options(true),
    );
    expect(built?.router.instances.map((i) => i.kind)).toEqual(["hypervisor", "beszel", "rollup"]);
    expect(built?.rollup?.retentionDays).toBe(30);
  });
});
