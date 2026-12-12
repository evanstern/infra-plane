// Spec 052 T006: agent-runtime configuration and wiring by configured kind.
import { createAgentKeyService } from "@infra-plane/core";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { buildAgentServices, ensureConfiguredAgentRuntime } from "../src/agent-runtime-wiring.js";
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

describe("agent runtime configuration", () => {
  it("is off by default, with a 2 second follower", () => {
    const c = loadConfig(base);
    expect(c.agentRuntime).toBeNull();
    expect(c.agentPollSeconds).toBe(2);
  });

  it("IP_AGENT_RUNTIME=fake selects the scripted runtime; production refuses it", () => {
    expect(loadConfig({ ...base, IP_AGENT_RUNTIME: "fake" }).agentRuntime).toEqual({
      kind: "fake",
    });
    expect(() => loadConfig({ ...base, IP_AGENT_RUNTIME: "fake", NODE_ENV: "production" })).toThrow(
      /IP_AGENT_RUNTIME: fake is not allowed/,
    );
    expect(() => loadConfig({ ...base, IP_AGENT_RUNTIME: "hermes" })).toThrow(ConfigError);
  });

  it("bounds the poll interval", () => {
    expect(loadConfig({ ...base, IP_AGENT_POLL_SECONDS: "5" }).agentPollSeconds).toBe(5);
    expect(() => loadConfig({ ...base, IP_AGENT_POLL_SECONDS: "0" })).toThrow(ConfigError);
  });
});

describe("agent runtime wiring", () => {
  const services = (env: Env) => {
    const store = createMemoryStore();
    const clock = () => new Date();
    const gate = {
      getPlan: async () => {
        throw new Error("unused");
      },
      planChange: async () => {
        throw new Error("unused");
      },
    };
    return buildAgentServices({
      config: loadConfig({ ...base, ...env }),
      store,
      clock,
      gate,
      agentKeys: createAgentKeyService(store, clock),
    });
  };

  it("offers hermes always and no configured runtime unless one is set", async () => {
    const s = services({});
    expect(s.agentRuntimes.kinds()).toEqual(["hermes"]);
    await ensureConfiguredAgentRuntime(loadConfig(base), s);
    expect(await s.agentRuntimes.list()).toEqual([]);
  });

  it("reads IP_RUNBOOK_MATCH, default runbook", () => {
    expect(loadConfig(base).runbookMatch).toBe("runbook");
    expect(loadConfig({ ...base, IP_RUNBOOK_MATCH: " playbook " }).runbookMatch).toBe("playbook");
  });

  it("offers fake and configures the demo runtime once", async () => {
    const s = services({ IP_AGENT_RUNTIME: "fake" });
    const config = loadConfig({ ...base, IP_AGENT_RUNTIME: "fake" });
    expect(s.agentRuntimes.kinds()).toEqual(["hermes", "fake"]);
    await ensureConfiguredAgentRuntime(config, s);
    await ensureConfiguredAgentRuntime(config, s);
    const runtimes = await s.agentRuntimes.list();
    expect(runtimes.map((r) => [r.name, r.role]).sort()).toEqual([
      ["demo-agent", "general"],
      ["demo-investigator", "investigator"],
    ]);
  });
});
