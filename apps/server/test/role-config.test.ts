// Spec 171 T007: IP_ROLE and the gateway settings. A bad value fails start naming docs/deploy.md#roles.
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
const problems = (env: Env): string => {
  try {
    loadConfig({ ...base, ...env });
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

describe("IP_ROLE", () => {
  it("defaults to all, with the gateway reached in process", () => {
    const cfg = loadConfig(base);
    expect(cfg.role).toBe("all");
    expect(cfg.gateway).toEqual({
      url: null,
      tokenEnv: "IP_GATEWAY_TOKEN",
      token: undefined,
      timeoutMs: 10_000,
    });
  });

  it("reads the token from the variable IP_GATEWAY_TOKEN_ENV names", () => {
    const cfg = loadConfig({
      ...base,
      IP_GATEWAY_TOKEN_ENV: "SVC_TOKEN",
      SVC_TOKEN: "abc",
      IP_GATEWAY_TOKEN: "ignored",
    });
    expect(cfg.gateway.tokenEnv).toBe("SVC_TOKEN");
    expect(cfg.gateway.token).toBe("abc");
  });

  it("refuses an unknown value and names the doc page", () => {
    const p = problems({ IP_ROLE: "both" });
    expect(p).toContain("IP_ROLE");
    expect(p).toContain("docs/deploy.md#roles");
  });

  it("role app needs the gateway URL and the token", () => {
    const p = problems({ IP_ROLE: "app" });
    expect(p).toContain("IP_GATEWAY_URL: is required when IP_ROLE=app");
    expect(p).toContain("docs/deploy.md#roles");
    expect(p).toContain("IP_GATEWAY_TOKEN: is required when IP_ROLE=app");
    expect(
      problems({ IP_ROLE: "app", IP_GATEWAY_URL: "ftp://x", IP_GATEWAY_TOKEN: "t" }),
    ).toContain("IP_GATEWAY_URL: must be an http(s) URL");
    const ok = loadConfig({
      ...base,
      IP_ROLE: "app",
      IP_GATEWAY_URL: "http://gateway.example.internal:8080/",
      IP_GATEWAY_TOKEN: "t",
      IP_GATEWAY_TIMEOUT_MS: "2500",
    });
    expect(ok.role).toBe("app");
    expect(ok.gateway).toMatchObject({
      url: "http://gateway.example.internal:8080",
      token: "t",
      timeoutMs: 2500,
    });
  });

  it("role gateway needs the token and nothing of the UI, sign-in or hypervisor", () => {
    const dbOnly: Env = { IP_DATABASE_URL: base.IP_DATABASE_URL as string };
    expect(() => loadConfig({ ...dbOnly, IP_ROLE: "gateway" })).toThrow(
      /IP_GATEWAY_TOKEN: is required/,
    );
    const cfg = loadConfig({ ...dbOnly, IP_ROLE: "gateway", IP_GATEWAY_TOKEN: "t" });
    expect(cfg.role).toBe("gateway");
    expect(cfg.gateway.token).toBe("t");
  });

  it("checks the timeout and the token variable name", () => {
    expect(problems({ IP_GATEWAY_TIMEOUT_MS: "5" })).toContain("IP_GATEWAY_TIMEOUT_MS");
    expect(problems({ IP_GATEWAY_TOKEN_ENV: "not a name" })).toContain("IP_GATEWAY_TOKEN_ENV");
  });
});
