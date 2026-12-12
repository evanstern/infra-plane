// Spec 066 T001: the two incident settings (IP_INCIDENT_SUGGEST_AFTER_MINUTES and
// IP_INCIDENT_KNOWLEDGE_STORE) and their validation. No store or network is contacted.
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
const AKASHIC = { IP_AKASHIC_URL: "http://akashic.example.internal:8000/mcp" };

const problems = (env: Env): string => {
  try {
    loadConfig({ ...base, ...env });
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

describe("incident configuration", () => {
  it("defaults to a 15 minute suggestion threshold and the shared knowledge store", () => {
    expect(loadConfig(base).incident).toEqual({ suggestAfterMinutes: 15, store: null });
  });

  it("reads the threshold", () => {
    const c = loadConfig({ ...base, IP_INCIDENT_SUGGEST_AFTER_MINUTES: "30" });
    expect(c.incident.suggestAfterMinutes).toBe(30);
  });

  it("refuses a threshold that is not a whole number of minutes from 1 to 1440", () => {
    for (const v of ["0", "1441", "abc", "1.5", "-3"]) {
      expect(problems({ IP_INCIDENT_SUGGEST_AFTER_MINUTES: v })).toContain(
        "IP_INCIDENT_SUGGEST_AFTER_MINUTES",
      );
    }
  });

  it("reads the filing store: akashic with its connection, fake outside production, none", () => {
    expect(
      loadConfig({ ...base, ...AKASHIC, IP_INCIDENT_KNOWLEDGE_STORE: "akashic" }).incident.store,
    ).toBe("akashic");
    expect(loadConfig({ ...base, IP_INCIDENT_KNOWLEDGE_STORE: "fake" }).incident.store).toBe(
      "fake",
    );
    expect(loadConfig({ ...base, IP_INCIDENT_KNOWLEDGE_STORE: "none" }).incident.store).toBe(
      "none",
    );
  });

  it("refuses akashic without its connection, the fake in production, and an unknown value", () => {
    expect(problems({ IP_INCIDENT_KNOWLEDGE_STORE: "akashic" })).toContain(
      "IP_INCIDENT_KNOWLEDGE_STORE",
    );
    const prod = problems({ NODE_ENV: "production", IP_INCIDENT_KNOWLEDGE_STORE: "fake" });
    expect(prod).toContain("IP_INCIDENT_KNOWLEDGE_STORE");
    expect(prod).toContain("production");
    expect(problems({ IP_INCIDENT_KNOWLEDGE_STORE: "other" })).toContain(
      "IP_INCIDENT_KNOWLEDGE_STORE",
    );
  });
});
