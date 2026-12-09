import { describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";

const SECRET = "s3cr3t-value-that-is-long-enough-123456";

const base: Env = {
  IP_PUBLIC_URL: "http://localhost:8080/",
  IP_DATABASE_URL: "postgres://ip:ip-db-pass@db.example.internal/ip",
  IP_SESSION_SECRET: SECRET,
  IP_OIDC_ISSUER: "https://id.example.internal",
  IP_OIDC_CLIENT_ID: "infra-plane",
  IP_OIDC_CLIENT_SECRET: "client-secret-value",
  IP_OIDC_OPERATOR_GROUP: "ops",
  IP_HYPERVISOR: "fake",
};

const failure = (env: Env, read?: (p: string) => string): ConfigError => {
  try {
    loadConfig(env, read);
  } catch (err) {
    if (err instanceof ConfigError) return err;
    throw err;
  }
  throw new Error("expected ConfigError");
};

describe("loadConfig", () => {
  it("applies defaults and trims the public URL", () => {
    const c = loadConfig(base);
    expect(c.port).toBe(8080);
    expect(c.planTtlMinutes).toBe(15);
    expect(c.publicUrl).toBe("http://localhost:8080");
    expect(c.oidc.groupsClaim).toBe("groups");
    expect(c.oidc.allowInsecureHttp).toBe(false);
    expect(c.hypervisor).toEqual({ kind: "fake" });
  });

  it("parses the subject allow-list and numbers", () => {
    const c = loadConfig({
      ...base,
      IP_OIDC_OPERATOR_GROUP: undefined,
      IP_OIDC_OPERATOR_SUBJECTS: " a , b,,c ",
      IP_PORT: "9090",
      IP_PLAN_TTL_MINUTES: "120",
    });
    expect(c.oidc.operatorSubjects).toEqual(["a", "b", "c"]);
    expect(c.oidc.operatorGroup).toBeUndefined();
    expect(c.port).toBe(9090);
    expect(c.planTtlMinutes).toBe(120);
  });

  it("refuses a start with neither operator setting", () => {
    const err = failure({ ...base, IP_OIDC_OPERATOR_GROUP: undefined });
    expect(err.message).toContain("IP_OIDC_OPERATOR_GROUP");
  });

  it("rejects a plan TTL outside 1-120", () => {
    expect(failure({ ...base, IP_PLAN_TTL_MINUTES: "0" }).message).toContain("IP_PLAN_TTL_MINUTES");
    expect(failure({ ...base, IP_PLAN_TTL_MINUTES: "121" }).message).toContain(
      "IP_PLAN_TTL_MINUTES",
    );
  });

  it("names the variable but never the value of a short secret", () => {
    const err = failure({ ...base, IP_SESSION_SECRET: "short-but-secret" });
    expect(err.message).toContain("IP_SESSION_SECRET");
    expect(err.message).not.toContain("short-but-secret");
  });

  it("never echoes values in any error", () => {
    const err = failure({
      IP_PUBLIC_URL: "not-a-url-secretish",
      IP_DATABASE_URL: "postgres://u:dbpw@x/y",
      IP_SESSION_SECRET: "tiny-secret",
      IP_OIDC_ISSUER: "also-not-a-url",
      IP_HYPERVISOR: "vmware-secretish",
      IP_PORT: "port-secretish",
    });
    for (const v of ["not-a-url-secretish", "tiny-secret", "vmware-secretish", "port-secretish"]) {
      expect(err.message).not.toContain(v);
    }
    for (const name of [
      "IP_PUBLIC_URL",
      "IP_SESSION_SECRET",
      "IP_OIDC_ISSUER",
      "IP_OIDC_CLIENT_ID",
      "IP_OIDC_CLIENT_SECRET",
      "IP_HYPERVISOR",
      "IP_PORT",
    ]) {
      expect(err.message).toContain(name);
    }
  });

  it("reads secrets from _FILE and trims one trailing newline", () => {
    const files: Record<string, string> = {
      "/run/secrets/session": `${SECRET}\n`,
      "/run/secrets/oidc": "from-file\n",
    };
    const c = loadConfig(
      {
        ...base,
        IP_SESSION_SECRET: undefined,
        IP_SESSION_SECRET_FILE: "/run/secrets/session",
        IP_OIDC_CLIENT_SECRET: undefined,
        IP_OIDC_CLIENT_SECRET_FILE: "/run/secrets/oidc",
      },
      (p) => {
        const v = files[p];
        if (v === undefined) throw new Error("ENOENT");
        return v;
      },
    );
    expect(c.sessionSecret).toBe(SECRET);
    expect(c.oidc.clientSecret).toBe("from-file");
  });

  it("refuses both X and X_FILE, and an unreadable file", () => {
    const both = failure({ ...base, IP_DATABASE_URL_FILE: "/run/secrets/db" }, () => "x");
    expect(both.message).toContain("IP_DATABASE_URL_FILE");
    const unreadable = failure(
      { ...base, IP_OIDC_CLIENT_SECRET: undefined, IP_OIDC_CLIENT_SECRET_FILE: "/nope" },
      () => {
        throw new Error("ENOENT");
      },
    );
    expect(unreadable.message).toContain("IP_OIDC_CLIENT_SECRET_FILE");
  });

  it("requires Proxmox settings only for IP_HYPERVISOR=proxmox", () => {
    const err = failure({ ...base, IP_HYPERVISOR: "proxmox" });
    expect(err.message).toContain("IP_PVE_URL");
    expect(err.message).toContain("IP_PVE_TOKEN_ID");
    expect(err.message).toContain("IP_PVE_TOKEN_SECRET");
    const c = loadConfig({
      ...base,
      IP_HYPERVISOR: "proxmox",
      IP_PVE_URL: "https://pve.example.internal:8006",
      IP_PVE_TOKEN_ID: "ip@pve!ip",
      IP_PVE_TOKEN_SECRET: "pve-secret",
      IP_PVE_INSECURE_TLS: "true",
    });
    expect(c.hypervisor).toMatchObject({ kind: "proxmox", insecureTls: true });
  });

  it("refuses insecure OIDC in production", () => {
    expect(
      loadConfig({ ...base, IP_OIDC_ALLOW_INSECURE_HTTP: "true" }).oidc.allowInsecureHttp,
    ).toBe(true);
    const err = failure({ ...base, IP_OIDC_ALLOW_INSECURE_HTTP: "true", NODE_ENV: "production" });
    expect(err.message).toContain("IP_OIDC_ALLOW_INSECURE_HTTP");
  });
});
