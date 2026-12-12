// Spec 072 T006: which ports the configuration wires for knowledge capture.
import { DEMO_RUNBOOK_PATH } from "@infra-plane/forge-fake";
import { describe, expect, it } from "vitest";
import { buildCaptureServices } from "../src/capture-wiring.js";
import { type Env, loadConfig } from "../src/config.js";

const base: Env = {
  IP_PUBLIC_URL: "http://localhost:8080/",
  IP_DATABASE_URL: "postgres://ip:ip-db-pass@db.example.internal/ip",
  IP_SESSION_SECRET: "s3cr3t-value-that-is-long-enough-123456",
  IP_OIDC_ISSUER: "https://id.example.internal",
  IP_OIDC_CLIENT_ID: "infra-plane",
  IP_OIDC_CLIENT_SECRET: "client-secret-value",
  IP_OIDC_OPERATOR_GROUP: "ops",
  IP_HYPERVISOR: "fake",
};

describe("buildCaptureServices", () => {
  it("wires nothing when nothing is configured", () => {
    expect(buildCaptureServices(loadConfig(base))).toEqual({});
  });

  it("wires the demo store and the demo forge under IP_FAKE_SOURCE", async () => {
    const c = buildCaptureServices(loadConfig({ ...base, IP_FAKE_SOURCE: "true" }));
    expect(c.knowledgeStore?.capabilities().write).toBe(true);
    expect(c.forgeChange?.repos).toEqual(["example/infra"]);
    // The demo's agent pull requests go to the same fake forge and demo repository (spec 117 D13).
    expect(c.agentPr?.repos).toEqual(["example/infra"]);
    expect(c.agentPr?.port).toBe(c.forgeChange?.port);
    expect(c.agentPr?.dailyMax).toBe(10);
    const file = await c.forgeChange?.port.readFile(
      { repo: "example/infra", ref: "main", path: DEMO_RUNBOOK_PATH },
      new Date(Date.now() + 1000),
    );
    expect(file).toContain("Backup runbook");
  });

  it("wires the GitHub change side and Akashic from their variables", () => {
    const c = buildCaptureServices(
      loadConfig({
        ...base,
        IP_KNOWLEDGE_STORE: "akashic",
        IP_AKASHIC_URL: "http://akashic.example.internal:8000/mcp",
        IP_CHANGE_REPOS: "example/infra",
        IP_GITHUB_TOKEN: "ghp-tok",
      }),
    );
    expect(c.knowledgeStore?.kind).toBe("akashic");
    expect(c.forgeChange?.port.name).toBe("github");
    expect(c.forgeChange?.repos).toEqual(["example/infra"]);
  });

  it("wires the GitHub agent PR side from IP_AGENT_PR_REPOS only, apart from the change side", () => {
    const c = buildCaptureServices(
      loadConfig({
        ...base,
        IP_AGENT_PR_REPOS: "example/infra",
        IP_AGENT_PR_DAILY_MAX: "3",
        IP_GITHUB_TOKEN: "ghp-tok",
      }),
    );
    expect(c.agentPr?.port.name).toBe("github");
    expect(c.agentPr?.repos).toEqual(["example/infra"]);
    expect(c.agentPr?.dailyMax).toBe(3);
    expect(c.forgeChange).toBeUndefined();
  });

  it("leaves the forge side off when only the knowledge store is set", () => {
    const c = buildCaptureServices(loadConfig({ ...base, IP_KNOWLEDGE_STORE: "fake" }));
    expect(c.knowledgeStore).toBeDefined();
    expect(c.forgeChange).toBeUndefined();
  });
});
