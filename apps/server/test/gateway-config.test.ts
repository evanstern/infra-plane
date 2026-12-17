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

describe("MCP upstreams file: bundles and hooks (spec 178)", () => {
  const upstreams = `
upstreams:
  - name: wiki
    url: http://wiki.example.internal/mcp
`;

  it("reads bundles and hooks next to the upstreams", () => {
    const cfg = load(`${upstreams}
bundles:
  - name: triage
    tools: [ext.wiki.search_*, ext.wiki.get_page]
    searchOnly: true
    limits: { perCaller: { rate: 30, burst: 5 } }
hooks:
  - id: no-etc
    adapter: deny-args
    stage: request
    rules: [{ pointer: /path, pattern: "^/etc" }]
  - id: audit-hook
    adapter: http
    stage: response
    url: https://hooks.example.internal/check
`);
    expect(cfg.mcpUpstreams).toMatchObject({
      source: "file",
      bundles: [{ name: "triage", searchOnly: true }],
      hooks: [
        { id: "no-etc", adapter: "deny-args" },
        { id: "audit-hook", adapter: "http", failMode: "refuse", timeoutMs: 3000 },
      ],
    });
  });

  it("a bundle naming a server that is not in the file is a start-up problem naming the page", () => {
    const p = problems(`${upstreams}
bundles:
  - name: triage
    tools: [ext.nowhere.*]
`);
    expect(p).toContain('bundles[0] "triage"');
    expect(p).toContain('"nowhere"');
    expect(p).toContain("docs/mcp-gateway.md#bundles");
  });

  it("hook problems name the adapter's docs page", () => {
    const p = problems(`${upstreams}
hooks:
  - id: bad
    adapter: deny-args
    stage: request
    rules: [{ pointer: /path, pattern: "(" }]
`);
    expect(p).toContain("docs/gateway/hook-deny-args.md");
    const late = problems(`${upstreams}
hooks:
  - id: late
    adapter: header-inject
    stage: response
    headers: [{ name: X-Team, valueRef: { kind: env, name: IP_TEAM } }]
`);
    expect(late).toContain("docs/gateway/hook-header-inject.md");
    expect(late).toContain("stage request only");
  });

  it("refuses unknown top-level keys and duplicate bundle names", () => {
    expect(problems(`${upstreams}\nextras: []\n`)).toContain("unknown key extras");
    expect(
      problems(`${upstreams}
bundles:
  - { name: a, tools: [ext.wiki.*] }
  - { name: a, tools: [ext.wiki.*] }
`),
    ).toContain("duplicate name");
  });
});

describe("tool search configuration (spec 178 D2)", () => {
  const cfg = (env: Env) => loadConfig({ ...base, ...env });
  const problemsOf = (env: Env): string => {
    try {
      cfg(env);
    } catch (err) {
      if (err instanceof ConfigError) return err.problems.join("\n");
      throw err;
    }
    throw new Error("expected ConfigError");
  };

  it("is off by default, and an adapter key without it is a problem", () => {
    expect(cfg({}).gatewaySearch).toEqual({ enabled: false, adapter: "lexical", embed: null });
    expect(problemsOf({ IP_GATEWAY_TOOL_SEARCH_ADAPTER: "lexical" })).toContain(
      "IP_GATEWAY_TOOL_SEARCH_ADAPTER",
    );
  });

  it("lexical needs nothing else", () => {
    expect(cfg({ IP_GATEWAY_TOOL_SEARCH: "on" }).gatewaySearch).toMatchObject({
      enabled: true,
      adapter: "lexical",
    });
    expect(
      problemsOf({
        IP_GATEWAY_TOOL_SEARCH: "on",
        IP_GATEWAY_EMBED_URL: "http://e.example.internal",
      }),
    ).toContain("docs/gateway/tool-search-lexical.md");
  });

  it("embeddings needs a URL and a model, and names its key by variable", () => {
    const on = {
      IP_GATEWAY_TOOL_SEARCH: "on",
      IP_GATEWAY_TOOL_SEARCH_ADAPTER: "embeddings",
    } as const;
    const p = problemsOf(on);
    expect(p).toContain("IP_GATEWAY_EMBED_URL");
    expect(p).toContain("IP_GATEWAY_EMBED_MODEL");
    expect(p).toContain("docs/gateway/tool-search-embeddings.md");
    expect(
      problemsOf({
        ...on,
        IP_GATEWAY_EMBED_URL: "http://e.example.internal",
        IP_GATEWAY_EMBED_MODEL: "demo-embed",
        IP_GATEWAY_EMBED_KEY_ENV: "IP_DEMO_EMBED_KEY",
      }),
    ).toContain("IP_DEMO_EMBED_KEY is not set");
    const ok = cfg({
      ...on,
      IP_GATEWAY_EMBED_URL: "http://e.example.internal",
      IP_GATEWAY_EMBED_MODEL: "demo-embed",
      IP_GATEWAY_EMBED_KEY_ENV: "IP_DEMO_EMBED_KEY",
      IP_DEMO_EMBED_KEY: "k",
    });
    expect(ok.gatewaySearch.embed).toEqual({
      url: "http://e.example.internal",
      model: "demo-embed",
      keyEnv: "IP_DEMO_EMBED_KEY",
    });
    expect(JSON.stringify(ok.gatewaySearch)).not.toContain('"k"');
  });

  it("the fake adapter is refused in production", () => {
    expect(
      problemsOf({
        IP_GATEWAY_TOOL_SEARCH: "on",
        IP_GATEWAY_TOOL_SEARCH_ADAPTER: "fake",
        NODE_ENV: "production",
      }),
    ).toContain("fake is not allowed");
  });

  it("rate defaults are whole calls a minute, or unset", () => {
    expect(cfg({}).gatewayLimits).toEqual({ perCaller: null, perUpstream: null });
    expect(
      cfg({ IP_GATEWAY_RATE_PER_CALLER: "60", IP_GATEWAY_RATE_PER_UPSTREAM: "600" }).gatewayLimits,
    ).toEqual({ perCaller: 60, perUpstream: 600 });
    expect(problemsOf({ IP_GATEWAY_RATE_PER_CALLER: "0" })).toContain(
      "docs/mcp-gateway.md#rate-limits",
    );
  });
});
