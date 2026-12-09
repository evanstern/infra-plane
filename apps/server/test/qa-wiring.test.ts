import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { createFakeLlm } from "@infra-plane/llm-fake";
import { createFakeSource } from "@infra-plane/source-fake";
import { describe, expect, it } from "vitest";
import { type Env, loadConfig } from "../src/config.js";
import { buildQaPorts } from "../src/qa-wiring.js";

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
  IP_LLM_URL: "https://llm.example.internal/v1",
  IP_LLM_MODEL: "model-a",
};
const akashic: Env = { IP_AKASHIC_URL: "https://akashic.example.internal/mcp" };
const hv = createFakeHypervisor();

describe("Q&A wiring", () => {
  it("wires no model and only the live source by default", () => {
    const qa = buildQaPorts(loadConfig(base), hv);
    expect(qa.llm).toBeNull();
    expect(qa.sources.map((s) => s.name)).toEqual(["hypervisor"]);
    expect(qa.sources[0]?.capabilities().kind).toBe("live");
    expect(qa.sourceDeadlineMs).toBe(4000);
    expect(qa.maxTurns).toBe(10);
  });

  it("adds Akashic only when its URL is set; the live source is always last and on", () => {
    const qa = buildQaPorts(loadConfig({ ...base, ...akashic }), hv);
    expect(qa.sources.map((s) => s.name)).toEqual(["akashic", "hypervisor"]);
  });

  it("every configured LLM adapter declares nativeCitations: false", () => {
    for (const env of [{ ...base, IP_LLM_KIND: "fake" }, openai]) {
      const qa = buildQaPorts(loadConfig(env), hv);
      expect(qa.llm).not.toBeNull();
      expect(qa.llm?.capabilities().nativeCitations).toBe(false);
    }
  });

  it("uses a real adapter factory when one is supplied", () => {
    const real = createFakeLlm();
    const liveSource = createFakeSource({ name: "hypervisor", kind: "live" });
    const docSource = createFakeSource({ name: "akashic" });
    const qa = buildQaPorts(loadConfig({ ...openai, ...akashic }), hv, {
      llmOpenai: (c) => {
        expect(c.model).toBe("model-a");
        return real;
      },
      sourceAkashic: () => docSource,
      sourceHypervisor: () => liveSource,
    });
    expect(qa.llm).toBe(real);
    expect(qa.sources).toEqual([docSource, liveSource]);
  });
});
