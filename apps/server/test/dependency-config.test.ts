// Spec 055 T008a: IP_DEPENDENCY_SOURCES (FR-014). Fake adapters only.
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

describe("dependency sources configuration", () => {
  it("is null (every configured source) when unset or blank", () => {
    expect(loadConfig(base).dependencySources).toBeNull();
    expect(loadConfig({ ...base, IP_DEPENDENCY_SOURCES: "" }).dependencySources).toBeNull();
  });

  it("parses a comma list, trimmed and de-duplicated", () => {
    expect(
      loadConfig({ ...base, IP_DEPENDENCY_SOURCES: " hypervisor, catalog ,hypervisor" })
        .dependencySources,
    ).toEqual(["hypervisor", "catalog"]);
  });

  it("an unknown name fails startup and names docs/dependencies.md", () => {
    const msg = problems({ IP_DEPENDENCY_SOURCES: "hypervisor,shares" });
    expect(msg).toContain("IP_DEPENDENCY_SOURCES");
    expect(msg).toContain('"shares"');
    expect(msg).toContain("docs/dependencies.md");
  });
});
