// Spec 129 R1: IP_DISCOVERY (fake) and IP_DISCOVERY_FILE. The file is schema-checked at start-up and
// its errors name docs/discovery.md and the rule, never a credential; the fake is refused in
// production; a Pi-hole password and a NetBox token are named by environment variables that must be set.
import { describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";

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
const FILE = "/etc/ip/discovery.json";
const fileEnv: Env = { ...base, IP_DISCOVERY_FILE: FILE, PIHOLE_PW: "x-value" };
const reader = (doc: unknown) => (path: string) => {
  if (path !== FILE) throw new Error("no such file");
  return typeof doc === "string" ? doc : JSON.stringify(doc);
};
const problemsOf = (env: Env, read: (p: string) => string): string => {
  try {
    loadConfig(env, read);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

const good = {
  instances: [
    {
      name: "lan",
      kind: "pihole-dhcp",
      url: "http://pihole.example.internal",
      passwordEnv: "PIHOLE_PW",
    },
    { name: "vms", kind: "hypervisor" },
    { name: "scanner", kind: "scan-nmap" },
  ],
  scan: { subnets: [{ cidr: "192.0.2.0/24" }] },
  sourceOfTruth: {
    kind: "netbox",
    url: "https://netbox.example.internal",
    tokenEnv: "NETBOX_TOKEN",
  },
};

describe("IP_DISCOVERY", () => {
  it("is off when unset", () => {
    expect(loadConfig(base).discovery).toBeNull();
  });

  it("fake turns the demo on, and is refused in production", () => {
    expect(loadConfig({ ...base, IP_DISCOVERY: "fake" }).discovery).toEqual({ source: "fake" });
    expect(
      problemsOf({ ...base, NODE_ENV: "production", IP_DISCOVERY: "fake" }, reader({})),
    ).toContain("IP_DISCOVERY: fake is not allowed when NODE_ENV=production");
  });

  it("reads the file and checks the variables it names", () => {
    const env = { ...fileEnv, NETBOX_TOKEN: "tok-value" };
    expect(loadConfig(env, reader(good)).discovery).toMatchObject({ source: "file", file: FILE });
    const text = problemsOf(fileEnv, reader(good));
    expect(text).toContain("tokenEnv NETBOX_TOKEN is not set");
    expect(text).toContain("see docs/discovery.md");
    expect(text).not.toContain("x-value");
  });

  it("names the file, the entry and the rule for a bad file", () => {
    const bad = {
      instances: [
        { name: "a", kind: "hypervisor" },
        { name: "a", kind: "runtime" },
      ],
    };
    const text = problemsOf(fileEnv, reader(bad));
    expect(text).toContain(`IP_DISCOVERY_FILE: ${FILE}:`);
    expect(text).toContain("duplicate name a");
    expect(problemsOf(fileEnv, reader("{ nope"))).toContain("is not valid JSON");
    expect(problemsOf(fileEnv, reader({ instances: [] }))).toContain(
      "must list at least one instance or a sourceOfTruth",
    );
  });

  it("refuses a scan subnet that names no scan instance", () => {
    const bad = {
      instances: [{ name: "vms", kind: "hypervisor" }],
      scan: { subnets: [{ cidr: "192.0.2.0/24" }] },
    };
    expect(problemsOf(fileEnv, reader(bad))).toContain("name the scan instance");
  });

  it("refuses the file together with IP_DISCOVERY", () => {
    expect(problemsOf({ ...fileEnv, IP_DISCOVERY: "fake" }, reader(good))).toContain(
      "IP_DISCOVERY: not allowed together with IP_DISCOVERY_FILE",
    );
  });
});
