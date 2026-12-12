// Spec 052 T006: agent-runtime configuration and wiring by configured kind.
import { createOpenClawFixture } from "@infra-plane/agent-runtime-openclaw";
import { createPaperclipFixture } from "@infra-plane/agent-runtime-paperclip";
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

  const paperclipEnv: Env = {
    ...base,
    IP_AGENT_RUNTIME: "paperclip",
    IP_PAPERCLIP_URL: "https://paperclip.example.internal/",
    IP_PAPERCLIP_API_KEY: "pc-secret-key",
    IP_PAPERCLIP_COMPANY: "company-example",
    IP_PAPERCLIP_AGENT: "agent-example",
  };

  it("IP_AGENT_RUNTIME=paperclip reads its variables; a missing one is named, never a value", () => {
    expect(loadConfig(paperclipEnv).agentRuntime).toEqual({
      kind: "paperclip",
      url: "https://paperclip.example.internal",
      apiKey: "pc-secret-key",
      company: "company-example",
      project: undefined,
      agent: "agent-example",
      fixturePort: null,
    });
    expect(
      loadConfig({ ...paperclipEnv, IP_PAPERCLIP_PROJECT: "project-example" }).agentRuntime,
    ).toMatchObject({ project: "project-example" });
    const err = (() => {
      try {
        loadConfig({ ...base, IP_AGENT_RUNTIME: "paperclip", IP_PAPERCLIP_URL: "not a url" });
      } catch (e) {
        return e as ConfigError;
      }
      return null;
    })();
    expect(err?.problems).toEqual(
      expect.arrayContaining([
        "IP_PAPERCLIP_API_KEY: is required when IP_AGENT_RUNTIME=paperclip",
        "IP_PAPERCLIP_COMPANY: is required when IP_AGENT_RUNTIME=paperclip",
        "IP_PAPERCLIP_AGENT: is required when IP_AGENT_RUNTIME=paperclip",
        "IP_PAPERCLIP_URL: must be an http(s) URL",
      ]),
    );
  });

  it("reads the key from IP_PAPERCLIP_API_KEY_FILE, and the fixture port is development only", () => {
    const { IP_PAPERCLIP_API_KEY: _drop, ...rest } = paperclipEnv;
    const c = loadConfig(
      { ...rest, IP_PAPERCLIP_API_KEY_FILE: "/run/secrets/pc" },
      () => "from-file\n",
    );
    expect(c.agentRuntime).toMatchObject({ apiKey: "from-file" });
    expect(
      loadConfig({ ...paperclipEnv, IP_PAPERCLIP_FIXTURE_PORT: "9509" }).agentRuntime,
    ).toMatchObject({ fixturePort: 9509 });
    expect(() =>
      loadConfig({ ...paperclipEnv, IP_PAPERCLIP_FIXTURE_PORT: "9509", NODE_ENV: "production" }),
    ).toThrow(/IP_PAPERCLIP_FIXTURE_PORT: not allowed/);
    expect(() => loadConfig({ ...base, IP_PAPERCLIP_FIXTURE_PORT: "9509" })).toThrow(
      /IP_PAPERCLIP_FIXTURE_PORT: only allowed with IP_AGENT_RUNTIME=paperclip/,
    );
  });

  it("IP_AGENT_RUNTIME=openclaw needs a URL and a token, and takes an optional agent", () => {
    const env: Env = {
      ...base,
      IP_AGENT_RUNTIME: "openclaw",
      IP_OPENCLAW_URL: "wss://openclaw.example.internal",
      IP_OPENCLAW_TOKEN: "oc-secret-token",
    };
    expect(loadConfig(env).agentRuntime).toEqual({
      kind: "openclaw",
      url: "wss://openclaw.example.internal",
      token: "oc-secret-token",
      agent: undefined,
    });
    expect(loadConfig({ ...env, IP_OPENCLAW_AGENT: "main" }).agentRuntime).toMatchObject({
      agent: "main",
    });
    expect(() => loadConfig({ ...base, IP_AGENT_RUNTIME: "openclaw" })).toThrow(
      /IP_OPENCLAW_URL: is required/,
    );
    expect(() => loadConfig({ ...env, IP_OPENCLAW_URL: "ftp://x.example.internal" })).toThrow(
      /IP_OPENCLAW_URL: must be a ws, wss, http or https URL/,
    );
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

  it("configures a Paperclip runtime that reads its key from the configuration and checks", async () => {
    const fixture = createPaperclipFixture({ apiKey: "pc-secret-key" });
    const { url } = await fixture.listen();
    try {
      const env: Env = { ...paperclipEnvFor(url), IP_PAPERCLIP_COMPANY: fixture.company };
      const s = services(env);
      expect(s.agentRuntimes.kinds()).toEqual(["hermes", "paperclip"]);
      const config = loadConfig({ ...base, ...env });
      await ensureConfiguredAgentRuntime(config, s);
      await ensureConfiguredAgentRuntime(config, s);
      const [rt] = await s.agentRuntimes.list();
      expect(rt).toMatchObject({
        name: "paperclip",
        kind: "paperclip",
        baseUrl: url,
        apiKeyEnv: "IP_PAPERCLIP_API_KEY",
      });
      expect(JSON.stringify(rt)).not.toContain("pc-secret-key");
      expect(await s.agentRuntimes.capabilities(rt?.id ?? "")).toEqual({
        stream: false,
        cancel: true,
        resume: true,
      });
      expect(await s.agentRuntimes.check(rt?.id ?? "")).toMatchObject({ ok: true });
      const port = await s.agentRuntimes.port(rt?.id ?? "");
      const run = await port.submit("Check", { contextIds: ["vm:1"] }, "k1");
      expect([...fixture.issues.values()]).toHaveLength(1);
      expect(run.ref).toBe("issue-1");
    } finally {
      await fixture.close();
    }
  });

  it("an unreachable Paperclip shows Unreachable and leaks neither key nor address", async () => {
    const fixture = createPaperclipFixture({ apiKey: "pc-secret-key" });
    const { url } = await fixture.listen();
    await fixture.close();
    const s = services(paperclipEnvFor(url));
    await ensureConfiguredAgentRuntime(loadConfig({ ...base, ...paperclipEnvFor(url) }), s);
    const [rt] = await s.agentRuntimes.list();
    const out = await s.agentRuntimes.check(rt?.id ?? "");
    expect(out).toMatchObject({ ok: false, status: "Unreachable" });
    expect(JSON.stringify(out)).not.toContain("pc-secret-key");
    expect(JSON.stringify(out)).not.toContain(url);
  });

  it("configures an OpenClaw runtime from a ws URL and checks the gateway", async () => {
    const fixture = createOpenClawFixture({ token: "oc-secret-token" });
    const { url } = await fixture.listen();
    try {
      const env: Env = {
        IP_AGENT_RUNTIME: "openclaw",
        IP_OPENCLAW_URL: url,
        IP_OPENCLAW_TOKEN: "oc-secret-token",
      };
      const s = services(env);
      expect(s.agentRuntimes.kinds()).toEqual(["hermes", "openclaw"]);
      await ensureConfiguredAgentRuntime(loadConfig({ ...base, ...env }), s);
      const [rt] = await s.agentRuntimes.list();
      expect(rt).toMatchObject({ name: "openclaw", kind: "openclaw" });
      expect(rt?.baseUrl).toBe(url.replace(/^ws/, "http"));
      expect(await s.agentRuntimes.check(rt?.id ?? "")).toMatchObject({ ok: true });
      const caps = await s.agentRuntimes.capabilities(rt?.id ?? "");
      expect(caps?.stream).toBe(true);
    } finally {
      await fixture.close();
    }
  });

  it("a wrong OpenClaw token shows Forbidden and never the token", async () => {
    const fixture = createOpenClawFixture({ token: "right-token" });
    const { url } = await fixture.listen();
    try {
      const env: Env = {
        IP_AGENT_RUNTIME: "openclaw",
        IP_OPENCLAW_URL: url,
        IP_OPENCLAW_TOKEN: "wrong-token-value",
      };
      const s = services(env);
      await ensureConfiguredAgentRuntime(loadConfig({ ...base, ...env }), s);
      const [rt] = await s.agentRuntimes.list();
      const out = await s.agentRuntimes.check(rt?.id ?? "");
      expect(out).toMatchObject({ ok: false, status: "Forbidden" });
      expect(JSON.stringify(out)).not.toContain("wrong-token-value");
    } finally {
      await fixture.close();
    }
  });
});

const paperclipEnvFor = (url: string): Env => ({
  IP_AGENT_RUNTIME: "paperclip",
  IP_PAPERCLIP_URL: url,
  IP_PAPERCLIP_API_KEY: "pc-secret-key",
  IP_PAPERCLIP_COMPANY: "company-example",
  IP_PAPERCLIP_AGENT: "agent-example",
});
