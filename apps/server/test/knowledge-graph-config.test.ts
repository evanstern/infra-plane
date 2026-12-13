// Spec 132: IP_KNOWLEDGE_GRAPH (fake | unset). fake is demo only and refused in production.
import { describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";
import { buildKnowledgeGraphSource } from "../src/knowledge-graph-wiring.js";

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

const problemsOf = (env: Env): string => {
  try {
    loadConfig(env);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

describe("IP_KNOWLEDGE_GRAPH", () => {
  it("adds no engine edges when unset", () => {
    const c = loadConfig(base);
    expect(c.knowledgeGraph).toBeNull();
    expect(buildKnowledgeGraphSource(c)).toBeNull();
  });

  it("fake builds the demo source", () => {
    const c = loadConfig({ ...base, IP_KNOWLEDGE_GRAPH: "fake" });
    expect(c.knowledgeGraph).toBe("fake");
    expect(buildKnowledgeGraphSource(c)?.name).toBe("docs-graph");
  });

  it("refuses fake in production and any other value", () => {
    expect(problemsOf({ ...base, IP_KNOWLEDGE_GRAPH: "fake", NODE_ENV: "production" })).toContain(
      "IP_KNOWLEDGE_GRAPH: fake is not allowed when NODE_ENV=production",
    );
    expect(problemsOf({ ...base, IP_KNOWLEDGE_GRAPH: "akashic" })).toContain("IP_KNOWLEDGE_GRAPH");
  });
});
