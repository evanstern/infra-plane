// Spec 122 D2: the old IP_LLM_* variables are one provider named `default`, and the router over the
// effective set is what the Q&A ports hand out. The off-LAN report reads URLs from configuration.
import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { createFakeLlm } from "@infra-plane/llm-fake";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { type Env, loadConfig } from "../src/config.js";
import { loadJudgeCalibration, modelsBaseline, offLanSources } from "../src/models-wiring.js";
import { buildQaPorts, realQaFactories } from "../src/qa-wiring.js";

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
const openai: Env = {
  ...base,
  IP_LLM_KIND: "openai",
  IP_LLM_URL: "http://10.0.0.5:11434/v1",
  IP_LLM_MODEL: "model-a",
  IP_LLM_JUDGE_MODEL: "model-j",
  IP_LLM_API_KEY: "key-value-never-shown",
};
const hv = createFakeHypervisor();
const clock = () => new Date("2026-12-12T12:00:00Z");

describe("modelsBaseline", () => {
  it("is null with no model configured", () => {
    expect(modelsBaseline(loadConfig(base))).toBeNull();
  });

  it("maps the old variables to one provider named default, answer and judge roles", () => {
    const b = modelsBaseline(loadConfig({ ...openai, IP_LLM_TOOL_CALLING: "true" }));
    expect(b).toEqual({
      providers: {
        default: {
          adapter: "openai-compatible",
          url: "http://10.0.0.5:11434/v1",
          keyEnv: "IP_LLM_API_KEY",
          toolCalling: "on",
        },
      },
      roles: {
        answer: { provider: "default", model: "model-a" },
        judge: { provider: "default", model: "model-j" },
      },
      localOnly: false,
      fromFile: false,
    });
    expect(modelsBaseline(loadConfig(openai))?.providers.default?.toolCalling).toBe("off");
  });

  it("maps the demo's fake model to a provider with tools on", () => {
    const b = modelsBaseline(loadConfig({ ...base, IP_LLM_KIND: "fake" }));
    expect(b?.providers.default).toMatchObject({ adapter: "fake", toolCalling: "on" });
  });
});

describe("the router over the effective set", () => {
  const factories = (seen: { model?: string | undefined; apiKey?: unknown }[]) => ({
    ...realQaFactories,
    llmOpenai: (c: { model: string; apiKey: unknown }) => {
      seen.push({ model: c.model, apiKey: c.apiKey });
      return createFakeLlm({ fallbackAnswer: ["ok"] });
    },
  });

  it("is the model of the Q&A ports, with a service behind Settings", async () => {
    const seen: { model?: string | undefined; apiKey?: unknown }[] = [];
    const qa = buildQaPorts(
      loadConfig(openai),
      hv,
      factories(seen),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { store: createMemoryStore(), clock },
    );
    expect(qa.models).toBeDefined();
    expect(qa.llm).toBe(qa.models?.llm);
    const text = await qa.llm?.complete({
      purpose: "answer",
      messages: [{ role: "user", content: "hi" }],
      maxTokens: 8,
      deadline: new Date(Date.now() + 5000),
    });
    expect(text).toBe("ok");
    expect(seen[0]?.model).toBe("model-a");
    // The key is read at the moment of use, from where the old variable put it.
    expect(typeof seen[0]?.apiKey).toBe("function");
    expect(JSON.stringify(await qa.models?.list())).not.toContain("key-value-never-shown");
  });

  it("has no service for a deployment with no model", () => {
    const qa = buildQaPorts(
      loadConfig(base),
      hv,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { store: createMemoryStore(), clock },
    );
    expect(qa.llm).toBeNull();
    expect(qa.models).toBeUndefined();
  });
});

describe("offLanSources", () => {
  it("lists URLs from configuration, never a token", () => {
    const c = loadConfig({
      ...base,
      IP_AKASHIC_URL: "https://akashic.example.com/mcp",
      IP_AKASHIC_TOKEN: "tok-never-shown",
    });
    const s = offLanSources(c);
    expect(s.map((x) => x.name)).toContain("Akashic knowledge");
    expect(JSON.stringify(s)).not.toContain("tok-never-shown");
  });
});

describe("loadJudgeCalibration", () => {
  it("reads the repo's built-in set: at least 40 cases per label", () => {
    const cases = loadJudgeCalibration();
    expect(cases.filter((c) => c.verdict === "supported").length).toBeGreaterThanOrEqual(40);
    expect(cases.filter((c) => c.verdict === "unsupported").length).toBeGreaterThanOrEqual(40);
  });
});
