// Spec 119 D4, D5: IP_RUNBOOK_COMMANDS (ssh | fake | unset) and the `runbook` account of the hygiene
// hosts file. fake is refused in production, ssh needs host access, and a runbook key variable that
// is unset refuses start-up by name (never a value).
import { describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";
import { buildHostCommand } from "../src/host-wiring.js";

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

const problemsOf = (env: Env, read: (p: string) => string = () => "[]"): string => {
  try {
    loadConfig(env, read);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

describe("IP_RUNBOOK_COMMANDS", () => {
  it("is off when unset", () => {
    expect(loadConfig(base).runbookCommands).toBeNull();
    expect(buildHostCommand(loadConfig(base), { clock: () => new Date() })).toBeNull();
  });

  it("fake needs nothing else and builds the demo's port", () => {
    const c = loadConfig({ ...base, IP_RUNBOOK_COMMANDS: "fake" });
    expect(c.runbookCommands).toBe("fake");
    const port = buildHostCommand(c, { clock: () => new Date() });
    expect(port?.kind).toBe("fake");
    expect(port?.targets().map((t) => t.entity)).toEqual(["vm:9004"]);
  });

  it("fake is refused when NODE_ENV=production, as IP_HYGIENE=fake is", () => {
    expect(problemsOf({ ...base, IP_RUNBOOK_COMMANDS: "fake", NODE_ENV: "production" })).toContain(
      "IP_RUNBOOK_COMMANDS: fake is not allowed when NODE_ENV=production",
    );
  });

  it("an unknown kind is refused, and ssh needs host access", () => {
    expect(problemsOf({ ...base, IP_RUNBOOK_COMMANDS: "telnet" })).toContain("IP_RUNBOOK_COMMANDS");
    expect(problemsOf({ ...base, IP_RUNBOOK_COMMANDS: "ssh" })).toMatch(
      /IP_RUNBOOK_COMMANDS: ssh needs IP_HYGIENE=ssh or IP_HYGIENE_HOSTS_FILE/,
    );
    expect(problemsOf({ ...base, IP_RUNBOOK_COMMANDS: "ssh", IP_HYGIENE: "fake" })).toMatch(
      /IP_RUNBOOK_COMMANDS: ssh needs/,
    );
  });

  it("ssh with IP_HYGIENE=ssh is accepted", () => {
    const c = loadConfig({ ...base, IP_RUNBOOK_COMMANDS: "ssh", IP_HYGIENE: "ssh" });
    expect(c.runbookCommands).toBe("ssh");
  });
});

describe("the runbook account of the hosts file", () => {
  const FILE = "/etc/infra-plane/hygiene-hosts.json";
  const entry = {
    entity: "vm:9001",
    address: "host-a.example.internal",
    user: "svc-hygiene",
    identityEnv: "IP_TEST_HYGIENE_KEY",
    knownHostsPath: "/etc/infra-plane/hygiene-known-hosts",
    runbook: { user: "ip-runbook", identityEnv: "IP_TEST_RUNBOOK_KEY" },
  };
  const env = (extra: Env = {}): Env => ({
    ...base,
    IP_HYGIENE_HOSTS_FILE: FILE,
    IP_TEST_HYGIENE_KEY: "set",
    ...extra,
  });

  it("parses user and key variable name, holding no key", () => {
    const c = loadConfig(env({ IP_TEST_RUNBOOK_KEY: "set" }), () => JSON.stringify([entry]));
    if (c.hygiene?.source !== "file") throw new Error("unreachable");
    expect(c.hygiene.targets[0]?.runbook).toEqual({
      user: "ip-runbook",
      identityEnv: "IP_TEST_RUNBOOK_KEY",
    });
    expect(JSON.stringify(c.hygiene)).not.toContain('"set"');
  });

  it("names an unset key variable, never a value, and refuses a stray field", () => {
    expect(problemsOf(env(), () => JSON.stringify([entry]))).toContain(
      "runbook.identityEnv IP_TEST_RUNBOOK_KEY is not set",
    );
    const stray = { ...entry, runbook: { ...entry.runbook, key: "x" } };
    expect(
      problemsOf(env({ IP_TEST_RUNBOOK_KEY: "set" }), () => JSON.stringify([stray])),
    ).toBeTruthy();
  });

  it("an entry without it has no runbook key at all", () => {
    const { runbook: _drop, ...plain } = entry;
    const c = loadConfig(env(), () => JSON.stringify([plain]));
    if (c.hygiene?.source !== "file") throw new Error("unreachable");
    expect("runbook" in (c.hygiene.targets[0] ?? {})).toBe(false);
  });
});
