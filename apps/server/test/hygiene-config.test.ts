// Spec 048 T001: host hygiene configuration (IP_HYGIENE_HOSTS_FILE, IP_HYGIENE). The file is read
// through the injected reader; no host is ever contacted, and no key value is ever read or kept.
import { randomBytes } from "node:crypto";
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

const FILE = "/etc/infra-plane/hygiene-hosts.json";
const KEY_BODY = randomBytes(24).toString("base64");
const KEY_VALUE = [
  ["-----BEGIN", "OPENSSH PRIVATE KEY-----"].join(" "),
  KEY_BODY,
  ["-----END", "OPENSSH PRIVATE KEY-----"].join(" "),
].join("\n");
const creds: Env = { IP_TEST_HYGIENE_KEY: KEY_VALUE };

const target = {
  entity: "vm:9001",
  address: "host-a.example.internal",
  user: "svc-hygiene",
  identityEnv: "IP_TEST_HYGIENE_KEY",
  knownHostsPath: "/etc/infra-plane/hygiene-known-hosts",
};

const withHosts = (hosts: unknown, env: Env = creds) =>
  loadConfig({ ...base, IP_HYGIENE_HOSTS_FILE: FILE, ...env }, () => JSON.stringify(hosts));
const problemsOf = (hosts: unknown, env: Env = creds): string => {
  try {
    withHosts(hosts, env);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

describe("hygiene configuration", () => {
  it("is absent when nothing is set", () => {
    expect(loadConfig(base).hygiene).toBeNull();
  });

  it("parses a hosts file, defaults port and sudo, and holds variable names, never keys", () => {
    const c = withHosts([
      target,
      { ...target, entity: "node:pve-a", address: "192.0.2.20", port: 2222, sudo: true },
    ]);
    expect(c.hygiene?.source).toBe("file");
    if (c.hygiene?.source !== "file") throw new Error("unreachable");
    expect(c.hygiene.file).toBe(FILE);
    expect(c.hygiene.targets).toEqual([
      { ...target, port: 22, sudo: false },
      { ...target, entity: "node:pve-a", address: "192.0.2.20", port: 2222, sudo: true },
    ]);
    const text = JSON.stringify(c);
    expect(text).not.toContain(KEY_BODY);
    expect(text).toContain("IP_TEST_HYGIENE_KEY");
  });

  it("refuses an identity variable that is not set, naming the variable and never a value", () => {
    const p = problemsOf([target], {});
    expect(p).toContain('[0] "vm:9001": identityEnv IP_TEST_HYGIENE_KEY is not set');
    expect(p).not.toContain(KEY_BODY);
    expect(problemsOf([target], { IP_TEST_HYGIENE_KEY: "" })).toContain(
      "identityEnv IP_TEST_HYGIENE_KEY is not set",
    );
  });

  it("refuses a bad entity, a missing field, a bad port and a bad variable name, by target", () => {
    expect(problemsOf([{ ...target, entity: "host:9001" }])).toMatch(
      /\[0\] "host:9001": entity: must be vm:/,
    );
    expect(problemsOf([{ ...target, entity: "vm:0" }])).toContain("entity");
    expect(problemsOf([{ ...target, address: undefined }])).toContain("address");
    expect(problemsOf([{ ...target, user: "" }])).toContain("user");
    expect(problemsOf([{ ...target, port: 70000 }])).toContain("port");
    expect(problemsOf([{ ...target, port: "22" }])).toContain("port");
    expect(problemsOf([{ ...target, identityEnv: "has space" }])).toContain(
      "must be an environment variable name",
    );
    expect(problemsOf([{ ...target, knownHostsPath: undefined }])).toContain("knownHostsPath");
    expect(problemsOf([{ ...target, sudo: "yes" }])).toContain("sudo");
  });

  it("refuses unknown keys, so a key written into the file is an error", () => {
    const p = problemsOf([{ ...target, privateKey: KEY_VALUE }]);
    expect(p).toContain("privateKey");
    expect(p).not.toContain(KEY_BODY);
  });

  it("refuses duplicate entities", () => {
    expect(problemsOf([target, { ...target }])).toContain('[1] "vm:9001": duplicate entity');
  });

  it("refuses a file that is empty, not JSON or unreadable", () => {
    expect(problemsOf([])).toContain("must list at least one target");
    expect(() => loadConfig({ ...base, IP_HYGIENE_HOSTS_FILE: FILE }, () => "{nope")).toThrow(
      /not valid JSON/,
    );
    expect(() =>
      loadConfig({ ...base, IP_HYGIENE_HOSTS_FILE: FILE }, () => {
        throw new Error("EACCES");
      }),
    ).toThrow(/cannot be read/);
  });

  describe("the optional patch account", () => {
    const patch = { user: "svc-patch", identityEnv: "IP_TEST_PATCH_KEY" };
    const patchCreds: Env = { ...creds, IP_TEST_PATCH_KEY: KEY_VALUE };

    it("parses patch: {user, identityEnv} per target and keeps the variable name, never the key", () => {
      const c = withHosts(
        [
          { ...target, patch },
          { ...target, entity: "vm:9002" },
        ],
        patchCreds,
      );
      if (c.hygiene?.source !== "file") throw new Error("unreachable");
      expect(c.hygiene.targets[0]?.patch).toEqual(patch);
      expect(c.hygiene.targets[1]?.patch).toBeUndefined();
      const text = JSON.stringify(c);
      expect(text).not.toContain(KEY_BODY);
      expect(text).toContain("IP_TEST_PATCH_KEY");
    });

    it("a patch variable that is not set stops start-up and names it, never a value", () => {
      const p = problemsOf([{ ...target, patch }], creds);
      expect(p).toContain('[0] "vm:9001": patch.identityEnv IP_TEST_PATCH_KEY is not set');
      expect(p).not.toContain(KEY_BODY);
      expect(problemsOf([{ ...target, patch }], { ...creds, IP_TEST_PATCH_KEY: "" })).toContain(
        "patch.identityEnv IP_TEST_PATCH_KEY is not set",
      );
    });

    it("refuses a bad shape: missing user, bad variable name, unknown key, a key in the file", () => {
      expect(
        problemsOf([{ ...target, patch: { identityEnv: patch.identityEnv } }], patchCreds),
      ).toContain("patch");
      expect(problemsOf([{ ...target, patch: { ...patch, user: "" } }], patchCreds)).toContain(
        "user",
      );
      expect(
        problemsOf([{ ...target, patch: { ...patch, identityEnv: "has space" } }], patchCreds),
      ).toContain("must be an environment variable name");
      const p = problemsOf([{ ...target, patch: { ...patch, privateKey: KEY_VALUE } }], patchCreds);
      expect(p).toContain("privateKey");
      expect(p).not.toContain(KEY_BODY);
    });
  });

  it("IP_HYGIENE=fake selects the demo", () => {
    expect(loadConfig({ ...base, IP_HYGIENE: "fake" }).hygiene).toEqual({ source: "fake" });
  });

  it("IP_HYGIENE=fake is refused in production, with the file, and for any other value", () => {
    expect(() => loadConfig({ ...base, IP_HYGIENE: "fake", NODE_ENV: "production" })).toThrow(
      /IP_HYGIENE: fake is not allowed when NODE_ENV=production/,
    );
    expect(() =>
      loadConfig({ ...base, IP_HYGIENE: "fake", IP_HYGIENE_HOSTS_FILE: FILE }, () => "[]"),
    ).toThrow(/IP_HYGIENE: not allowed together with IP_HYGIENE_HOSTS_FILE; choose one/);
    expect(() => loadConfig({ ...base, IP_HYGIENE: "telnet" })).toThrow(/must be "fake" or "ssh"/);
  });

  it("the hosts file is allowed in production", () => {
    expect(withHosts([target], { ...creds, NODE_ENV: "production" }).hygiene?.source).toBe("file");
  });
});
