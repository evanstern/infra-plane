// Spec 178: the file's hooks and the search settings become the gateway's adapters, in file order.
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { buildHooks, buildToolSearch } from "../src/gateway-wiring.js";

const base = {
  IP_PUBLIC_URL: "http://localhost:8080",
  IP_DATABASE_URL: "postgres://ip:ip-db-pass@db.example.internal/ip",
  IP_SESSION_SECRET: "s3cr3t-value-that-is-long-enough-123456",
  IP_OIDC_ISSUER: "https://id.example.internal",
  IP_OIDC_CLIENT_ID: "infra-plane",
  IP_OIDC_CLIENT_SECRET: "client-secret-value",
  IP_OIDC_OPERATOR_GROUP: "ops",
  IP_HYPERVISOR: "fake",
};

const file = `
upstreams:
  - name: wiki
    url: http://wiki.example.internal/mcp
hooks:
  - id: first
    adapter: deny-args
    stage: request
    rules: [{ pointer: /path, pattern: "^/etc" }]
  - id: second
    adapter: http
    stage: response
    url: https://hooks.example.internal/check
    failMode: continue
  - id: third
    adapter: fake
    stage: request
`;

describe("gateway wiring (spec 178)", () => {
  it("builds the hooks in file order, http ones included", () => {
    const config = loadConfig({ ...base, IP_MCP_UPSTREAMS_FILE: "/f.yaml" }, () => file);
    expect(buildHooks(config, () => undefined).map((h) => `${h.id}:${h.adapter}`)).toEqual([
      "first:deny-args",
      "second:http",
      "third:fake",
    ]);
  });

  it("builds no hooks and no search without being asked", () => {
    const config = loadConfig(base);
    expect(buildHooks(config, () => undefined)).toEqual([]);
    expect(buildToolSearch(config, () => undefined)).toBeUndefined();
  });

  it("builds the adapter the config names", () => {
    const pick = (env: Record<string, string>) =>
      buildToolSearch(loadConfig({ ...base, IP_GATEWAY_TOOL_SEARCH: "on", ...env }), () => "k");
    expect(pick({})?.adapter).toBe("lexical");
    expect(pick({ IP_GATEWAY_TOOL_SEARCH_ADAPTER: "fake" })?.adapter).toBe("fake");
    expect(
      pick({
        IP_GATEWAY_TOOL_SEARCH_ADAPTER: "embeddings",
        IP_GATEWAY_EMBED_URL: "http://e.example.internal",
        IP_GATEWAY_EMBED_MODEL: "demo-embed",
      })?.adapter,
    ).toBe("embeddings");
  });
});
