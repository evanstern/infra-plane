// Spec 065 T001: expiry configuration (IP_EXPIRY_FILE, IP_EXPIRY, IP_EXPIRY_CONTROL_PORT) and its
// wiring. The file is read through the injected reader; no host, registry or tailnet is contacted.
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";
import { buildExpiry } from "../src/expiry-wiring.js";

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
const FILE = "/etc/infra-plane/expiry.json";
const creds: Env = { IP_TEST_TS_KEY: "tskey-api-example-not-a-real-key" };

const tls = {
  adapter: "tls",
  name: "web",
  targets: [{ host: "wiki.example.internal", entity: "vm:9001" }],
};
const rdap = { adapter: "rdap", name: "domains", domains: [{ domain: "example.net" }] };
const ts = {
  adapter: "tailscale",
  name: "tailnet",
  tailnet: "tail-example.ts.net",
  apiKeyEnv: "IP_TEST_TS_KEY",
};
const good = {
  sources: [tls, rdap, ts],
  windows: { domain: { noticeDays: 60 } },
  tunnelDownAfterMinutes: 20,
  collectEvery: "3h",
};

const withFile = (file: unknown, env: Env = creds) =>
  loadConfig({ ...base, IP_EXPIRY_FILE: FILE, ...env }, () => JSON.stringify(file));
const problemsOf = (file: unknown, env: Env = creds): string => {
  try {
    withFile(file, env);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  return "";
};

describe("expiry configuration", () => {
  it("is null without IP_EXPIRY and IP_EXPIRY_FILE", () => {
    expect(loadConfig(base).expiry).toBeNull();
  });

  it("parses a file with the defaults filled in", () => {
    const c = withFile({ sources: [tls] });
    expect(c.expiry).toMatchObject({
      source: "file",
      file: FILE,
      settings: { tunnelDownAfterMinutes: 30, collectEvery: "6h", windows: {} },
    });
    const src = c.expiry?.source === "file" ? c.expiry.settings.sources[0] : null;
    expect(src).toMatchObject({ adapter: "tls", timeoutMs: 5000, discover: [] });
    expect(src && src.adapter === "tls" ? src.targets[0]?.port : null).toBe(443);
  });

  it("parses all three adapters together", () => {
    const c = withFile(good);
    expect(c.expiry?.source === "file" && c.expiry.settings.sources.map((s) => s.adapter)).toEqual([
      "tls",
      "rdap",
      "tailscale",
    ]);
  });

  it("refuses a bad file with problems that name docs/expiry.md and the entry", () => {
    expect(problemsOf({ sources: [] })).toMatch(/must list at least one source.*docs\/expiry\.md/);
    expect(problemsOf({ sources: [{ adapter: "carrier-pigeon", name: "x" }] })).toContain(
      "IP_EXPIRY_FILE",
    );
    expect(problemsOf({ sources: [{ ...tls, targets: [] }] })).toMatch(
      /sources\[0\] "web": must list at least one target/,
    );
    expect(problemsOf({ sources: [{ ...rdap, domains: [] }] })).toMatch(/at least one domain/);
    expect(problemsOf({ sources: [tls, tls] })).toMatch(/duplicate source name/);
    expect(problemsOf({ sources: [{ ...tls, discover: ["catalog"] }] })).toMatch(
      /discover is not available yet/,
    );
    expect(problemsOf({ sources: [tls], windows: { domain: { noticeDays: 5 } } })).toMatch(
      /windows\.domain: soonDays must not be more than noticeDays/,
    );
    expect(problemsOf({ sources: [tls], nope: 1 })).toContain("docs/expiry.md");
  });

  it("refuses an unset or malformed key variable by name, never a value", () => {
    expect(problemsOf({ sources: [ts] }, {})).toMatch(/apiKeyEnv IP_TEST_TS_KEY is not set/);
    expect(problemsOf({ sources: [{ ...ts, apiKeyEnv: "not a name" }] })).toMatch(
      /must be an environment variable name/,
    );
    expect(
      problemsOf({ sources: [ts, { ...ts, name: "x", apiKeyEnv: "IP_TEST_TS_KEY" }] }),
    ).not.toContain("tskey-");
  });

  it("refuses a file that is not JSON or cannot be read", () => {
    expect(() => loadConfig({ ...base, IP_EXPIRY_FILE: FILE }, () => "not json")).toThrow(
      /not valid JSON.*docs\/expiry\.md/s,
    );
    expect(() =>
      loadConfig({ ...base, IP_EXPIRY_FILE: FILE }, () => {
        throw new Error("ENOENT");
      }),
    ).toThrow(/cannot be read/);
  });

  it("IP_EXPIRY=fake is demo only and excludes the file", () => {
    expect(loadConfig({ ...base, IP_EXPIRY: "fake" }).expiry).toEqual({ source: "fake" });
    expect(() => loadConfig({ ...base, IP_EXPIRY: "fake", NODE_ENV: "production" })).toThrow(
      /IP_EXPIRY: fake is not allowed/,
    );
    expect(() =>
      loadConfig({ ...base, IP_EXPIRY: "fake", IP_EXPIRY_FILE: FILE }, () => "{}"),
    ).toThrow(/not allowed together/);
    expect(() => loadConfig({ ...base, IP_EXPIRY: "real" })).toThrow(/IP_EXPIRY/);
  });
});

describe("expiry wiring", () => {
  const clock = () => new Date("2026-12-12T12:00:00.000Z");
  const store = createMemoryStore();

  it("builds nothing without configuration", () => {
    expect(buildExpiry(loadConfig(base), { clock, store })).toBeNull();
  });

  it("builds the demo: one fake source, a job, and a five-minute cadence", async () => {
    const built = buildExpiry(loadConfig({ ...base, IP_EXPIRY: "fake" }), { clock, store });
    expect(built?.fakes.map((f) => f.name)).toEqual(["demo"]);
    expect(built?.job.id).toBe("expiry.collect");
    expect(built?.collectEvery).toBe("5m");
    await built?.service.collect(new Date(clock().getTime() + 60_000));
    expect((await built?.service.report())?.items).toHaveLength(6);
  });

  it("builds the real adapters from a file without contacting them", async () => {
    const built = buildExpiry(withFile(good), { clock, store: createMemoryStore(), env: creds });
    expect(built?.service.sourceNames()).toEqual(["web", "domains", "tailnet"]);
    expect(built?.collectEvery).toBe("3h");
    expect(built?.fakes).toEqual([]);
    const windows = await built?.service.windows();
    expect(windows?.effective.domain.noticeDays).toBe(60);
    expect(windows?.tunnelDownAfterMinutes).toBe(20);
  });

  it("refuses an unset key variable by name when building", () => {
    expect(() => buildExpiry(withFile(good), { clock, store, env: {} })).toThrow(
      /IP_TEST_TS_KEY is not set/,
    );
  });
});
