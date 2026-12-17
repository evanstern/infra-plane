// Spec 181 T002: sandbox configuration. Nothing is on by assumption; errors name the doc page.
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
const lxc: Env = {
  ...base,
  IP_SANDBOX: "proxmox-lxc",
  IP_SANDBOX_PROXMOX_TEMPLATE: "9100",
  IP_SANDBOX_PROXMOX_NODE: "pve-demo",
  IP_SANDBOX_PROXMOX_VMID_RANGE: "9000-9009",
  IP_SANDBOX_PROXMOX_HOST: "pve-demo",
};
const RECIPES = `recipes:
  - id: compose
    applies: { family: stack }
    image: check-tools
    files: declared
    workdir: /work
    argv: [docker, compose, config, -q]
`;

const problemsOf = (env: Env, read: (p: string) => string = () => RECIPES): string => {
  try {
    loadConfig(env, read);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  return "";
};

describe("sandbox configuration", () => {
  it("is absent by default", () => {
    expect(loadConfig(base, () => "").sandbox).toBeNull();
  });

  it("reads the fake with defaults", () => {
    const c = loadConfig({ ...base, IP_SANDBOX: "fake" }, () => "").sandbox;
    expect(c).toMatchObject({
      adapter: "fake",
      maxOpen: 2,
      execTimeoutSec: 60,
      defaults: { cpu: 1, memoryMb: 512, diskMb: 2048, idleSec: 600 },
    });
  });

  it("refuses the fake in production, naming the page", () => {
    const p = problemsOf({ ...base, IP_SANDBOX: "fake", NODE_ENV: "production" });
    expect(p).toContain("IP_SANDBOX: fake is not allowed when NODE_ENV=production");
    expect(p).toContain("docs/sandbox/fake.md");
  });

  it("refuses a key without IP_SANDBOX", () => {
    expect(problemsOf({ ...base, IP_SANDBOX_CPU: "2" })).toContain(
      "IP_SANDBOX_CPU: is only used with IP_SANDBOX",
    );
  });

  it("checks numbers and the adapter name", () => {
    expect(problemsOf({ ...base, IP_SANDBOX: "fake", IP_SANDBOX_CPU: "0" })).toContain(
      "IP_SANDBOX_CPU: must be a whole number from 1 to 64",
    );
    expect(problemsOf({ ...base, IP_SANDBOX: "docker" })).toContain("IP_SANDBOX:");
  });

  it("reads the proxmox-lxc adapter and names its page for each missing key", () => {
    expect(loadConfig(lxc, () => "").sandbox?.proxmox).toMatchObject({
      template: 9100,
      node: "pve-demo",
      vmidRange: { from: 9000, to: 9009 },
      bridge: null,
    });
    const p = problemsOf({ ...base, IP_SANDBOX: "proxmox-lxc" });
    expect(p).toContain("IP_SANDBOX_PROXMOX_TEMPLATE: is required");
    expect(p).toContain("docs/sandbox/proxmox-lxc.md");
  });

  it("keeps the template out of the range and the range small", () => {
    expect(problemsOf({ ...lxc, IP_SANDBOX_PROXMOX_TEMPLATE: "9005" })).toContain(
      "outside IP_SANDBOX_PROXMOX_VMID_RANGE",
    );
    expect(problemsOf({ ...lxc, IP_SANDBOX_PROXMOX_VMID_RANGE: "9000-9500" })).toContain(
      "IP_SANDBOX_PROXMOX_VMID_RANGE",
    );
  });

  it("refuses adapter keys of another adapter", () => {
    expect(
      problemsOf({ ...base, IP_SANDBOX: "fake", IP_SANDBOX_PROXMOX_NODE: "pve-demo" }),
    ).toContain("is only used with IP_SANDBOX=proxmox-lxc");
  });

  it("reads and checks the recipes file", () => {
    const ok = loadConfig(
      { ...base, IP_SANDBOX: "fake", IP_SANDBOX_CHECKS_FILE: "/c.yaml" },
      () => RECIPES,
    );
    expect(ok.sandbox?.recipes.map((r) => r.id)).toEqual(["compose"]);
    const bad = problemsOf(
      { ...base, IP_SANDBOX: "fake", IP_SANDBOX_CHECKS_FILE: "/c.yaml" },
      () => "recipes:\n  - id: x\n    applies: { family: stack }\n",
    );
    expect(bad).toContain("IP_SANDBOX_CHECKS_FILE: /c.yaml:");
    const dup = problemsOf(
      { ...base, IP_SANDBOX: "fake", IP_SANDBOX_CHECKS_FILE: "/c.yaml" },
      () => RECIPES + RECIPES.split("\n").slice(1).join("\n"),
    );
    expect(dup).toContain('recipe "compose" is listed twice');
  });
});
