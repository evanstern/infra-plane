// Spec 077 T009: IP_MCP_UPSTREAMS_FILE (YAML or JSON) and IP_MCP_UPSTREAMS=fake. The file is read
// through the injected reader; nothing is contacted, and a header's variable need not be set.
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
const FILE = "/etc/infra-plane/mcp-upstreams.yaml";
const load = (text: string, env: Env = {}) =>
  loadConfig({ ...base, IP_MCP_UPSTREAMS_FILE: FILE, ...env }, () => text);
const problems = (text: string, env: Env = {}): string => {
  try {
    load(text, env);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

describe("MCP upstreams configuration", () => {
  it("is absent when nothing is set", () => {
    expect(loadConfig(base).mcpUpstreams).toBeNull();
  });

  it("reads a YAML file with an upstreams list; a header variable need not be set", () => {
    const cfg = load(`
upstreams:
  - name: wiki
    url: http://wiki.example.internal/mcp
    description: Wiki tools
    policy: allowList
    allowTools: [search]
    headers:
      - name: Authorization
        valueRef: { kind: env, name: IP_MCP_WIKI_TOKEN }
`);
    expect(cfg.mcpUpstreams).toMatchObject({
      source: "file",
      file: FILE,
      entries: [{ name: "wiki", policy: "allowList", allowTools: ["search"] }],
    });
  });

  it("reads JSON, and a bare list", () => {
    const text = JSON.stringify([{ name: "a", url: "https://a.example.internal/mcp" }]);
    expect(load(text).mcpUpstreams).toMatchObject({ entries: [{ name: "a" }] });
  });

  it("names the entry and the rule for every problem", () => {
    const p = problems(`
- name: Wiki
  url: http://wiki.example.internal/mcp
- name: ok
  url: ftp://x
  policy: everything
`);
    expect(p).toContain("IP_MCP_UPSTREAMS_FILE: /etc/infra-plane/mcp-upstreams.yaml");
    expect(p.split("\n").length).toBeGreaterThanOrEqual(2);
    expect(problems("- name: a\n  url: http://a.example.internal\n  transport: stdio\n")).toContain(
      "transport",
    );
    expect(
      problems(
        "- {name: a, url: http://a.example.internal}\n- {name: a, url: http://b.example.internal}\n",
      ),
    ).toContain("duplicate name");
    expect(problems("{{{")).toContain("not valid YAML");
    expect(problems("- name: a\n  url: http://a.example.internal\n  token: s\n")).toContain(
      "token",
    );
  });

  it("fake is for the demo: refused in production and together with a file", () => {
    expect(loadConfig({ ...base, IP_MCP_UPSTREAMS: "fake" }).mcpUpstreams).toEqual({
      source: "fake",
    });
    expect(() => loadConfig({ ...base, IP_MCP_UPSTREAMS: "fake", NODE_ENV: "production" })).toThrow(
      /not allowed when NODE_ENV=production/,
    );
    expect(problems("[]", { IP_MCP_UPSTREAMS: "fake" })).toContain("choose one");
    expect(() => loadConfig({ ...base, IP_MCP_UPSTREAMS: "http" })).toThrow(/must be "fake"/);
  });
});
