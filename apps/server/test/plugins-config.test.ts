// Spec 126 T004: the `plugins` section (IP_PLUGINS_FILE), `kind: plugin` on the four read ports'
// configurations, the shared client wiring and `realm plugin-check`. The plugin under test is the
// example plugin on a loopback port; nothing else is contacted.
import { startExamplePlugin } from "@infra-plane/plugin-example";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";
import { buildExpiry } from "../src/expiry-wiring.js";
import { buildHealth } from "../src/health-wiring.js";
import { buildLogs } from "../src/logs-wiring.js";
import { pluginsFor } from "../src/plugins-wiring.js";
import { type RealmIo, runRealm } from "../src/realm-commands.js";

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
const TOKEN = "plugin-test-token-not-real";

const files = (fs: Record<string, unknown>) => (path: string) => {
  const v = fs[path];
  if (v === undefined) throw new Error("ENOENT");
  return JSON.stringify(v);
};
const withFiles = (env: Env, fs: Record<string, unknown>) =>
  loadConfig({ ...base, ...env }, files(fs));
const problemsOf = (env: Env, fs: Record<string, unknown>): string => {
  try {
    withFiles(env, fs);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  return "";
};

const plugin = {
  name: "example",
  url: "https://plugin.example.internal/mcp",
  tokenEnv: "IP_T_TOKEN",
};
const env = { IP_PLUGINS_FILE: "/p.json", IP_T_TOKEN: TOKEN };

describe("plugins file", () => {
  it("is empty without IP_PLUGINS_FILE", () => {
    expect(loadConfig(base).plugins).toEqual([]);
  });

  it("parses a list of plugins", () => {
    const c = withFiles(env, {
      "/p.json": [plugin, { name: "second", url: "http://127.0.0.1:9/mcp", deadlineMs: 2000 }],
    });
    expect(c.plugins.map((p) => p.name)).toEqual(["example", "second"]);
  });

  it("reports problems that name the file, the plugin and docs/plugins.md", () => {
    const p = problemsOf(env, {
      "/p.json": [
        plugin,
        { ...plugin },
        { name: "bad-url", url: "ftp://x.example.internal/mcp" },
        { name: "no-token", url: "http://x.example.internal/mcp", tokenEnv: "IP_MISSING" },
      ],
    });
    expect(p).toContain('IP_PLUGINS_FILE: /p.json: [1] "example": duplicate plugin name');
    expect(p).toContain('[2] "bad-url": url must be an http(s) URL');
    expect(p).toContain('[3] "no-token": tokenEnv IP_MISSING is not set');
    expect(p).toContain("(see docs/plugins.md)");
    expect(p).not.toContain(TOKEN);
  });

  it("refuses a bad name, a bad variable name and an unknown key without echoing values", () => {
    const p = problemsOf(env, {
      "/p.json": [
        { name: "bad name", url: "http://x.example.internal/mcp" },
        { name: "env", url: "http://x.example.internal/mcp", tokenEnv: "not a name" },
        { name: "a", url: "http://x.example.internal/mcp", token: "inline-secret-value" },
      ],
    });
    expect(p).toContain("name: must be 1 to 64 letters");
    expect(p).toContain("tokenEnv: must be an environment variable name");
    expect(p).toContain('Unrecognized key: "token"');
    expect(p).not.toContain("inline-secret-value");
  });

  it("is a realm manifest section", () => {
    const manifest =
      "version: 1\nplugins:\n  - name: example\n    url: https://plugin.example.internal/mcp\n";
    const c = loadConfig({ ...base, IP_REALM_FILE: "/r.yaml" }, (path) => {
      if (path === "/r.yaml") return manifest;
      throw new Error("ENOENT");
    });
    expect(c.plugins.map((p) => p.name)).toEqual(["example"]);
    expect(c.realm.sections.find((s) => s.section === "plugins")).toMatchObject({
      variable: "IP_PLUGINS_FILE",
      source: "realm",
    });
  });
});

describe("kind plugin on the read ports", () => {
  const health = (sources: unknown[]) => ({
    env: { ...env, IP_HEALTH_SOURCES_FILE: "/h.json" },
    fs: { "/p.json": [plugin], "/h.json": sources },
  });

  it("accepts a plugin-backed health source for each port", () => {
    const h = health([
      { name: "p-checks", kind: "plugin", plugin: "example", port: "checks" },
      { name: "p-metrics", kind: "plugin", plugin: "example", port: "metrics" },
    ]);
    const c = withFiles(h.env, h.fs);
    expect(c.health).toMatchObject({ source: "file" });
  });

  it("refuses an unknown plugin, a missing port and fields the kind does not use", () => {
    const h = health([
      { name: "a", kind: "plugin", plugin: "nope", port: "checks" },
      { name: "b", kind: "plugin", plugin: "example" },
      { name: "c", kind: "plugin", plugin: "example", port: "checks", url: "http://x" },
      { name: "d", kind: "gatus", url: "http://x.example.internal", plugin: "example" },
    ]);
    const p = problemsOf(h.env, h.fs);
    expect(p).toContain('[0] "a": plugin "nope" is not listed in IP_PLUGINS_FILE');
    expect(p).toContain('[1] "b": port is required for kind plugin');
    expect(p).toContain('[2] "c": url is not used by kind plugin');
    expect(p).toContain('[3] "d": plugin and port are only used by kind plugin');
    expect(p).toContain("docs/plugins.md");
  });

  it("accepts and checks a plugin-backed log store", () => {
    const e = { ...env, IP_LOGS_FILE: "/l.json" };
    const ok = withFiles(e, {
      "/p.json": [plugin],
      "/l.json": { store: { kind: "plugin", name: "logs", plugin: "example" } },
    });
    expect(ok.logs).toMatchObject({ source: "file" });
    const p = problemsOf(e, {
      "/p.json": [plugin],
      "/l.json": { store: { kind: "plugin", name: "logs", plugin: "nope", url: "http://x" } },
    });
    expect(p).toContain('store: plugin "nope" is not listed in IP_PLUGINS_FILE');
    expect(p).toContain("store: url is not used by kind plugin");
    const q = problemsOf(e, {
      "/p.json": [plugin],
      "/l.json": { store: { kind: "plugin", name: "logs" } },
    });
    expect(q).toContain("store: plugin is required for kind plugin");
    const r = problemsOf(e, {
      "/p.json": [plugin],
      "/l.json": {
        store: { kind: "loki", name: "logs", url: "http://x.example.internal", plugin: "example" },
      },
    });
    expect(r).toContain("store: plugin is only used by kind plugin");
  });

  it("accepts and checks a plugin-backed expiry source", () => {
    const e = { ...env, IP_EXPIRY_FILE: "/x.json" };
    const ok = withFiles(e, {
      "/p.json": [plugin],
      "/x.json": { sources: [{ adapter: "plugin", name: "p", plugin: "example" }] },
    });
    expect(ok.expiry).toMatchObject({ source: "file" });
    const p = problemsOf(e, {
      "/p.json": [plugin],
      "/x.json": { sources: [{ adapter: "plugin", name: "p", plugin: "nope" }] },
    });
    expect(p).toContain('sources[0] "p": plugin "nope" is not listed in IP_PLUGINS_FILE');
    expect(p).toContain("docs/plugins.md");
  });

  it("refuses a reference when no plugins are configured", () => {
    const p = problemsOf(
      { IP_EXPIRY_FILE: "/x.json" },
      { "/x.json": { sources: [{ adapter: "plugin", name: "p", plugin: "example" }] } },
    );
    expect(p).toContain('plugin "example" is not listed in IP_PLUGINS_FILE');
  });
});

describe("demo example plugin", () => {
  it("lists the example plugin with IP_PLUGIN_EXAMPLE_PORT, and refuses it in production", () => {
    const c = loadConfig({ ...base, IP_HEALTH: "fake", IP_PLUGIN_EXAMPLE_PORT: "9511" });
    expect(c.pluginExample).toEqual({ name: "example", port: 9511 });
    expect(c.plugins).toEqual([{ name: "example", url: "http://127.0.0.1:9511/mcp" }]);
    expect(problemsOf({ NODE_ENV: "production", IP_PLUGIN_EXAMPLE_PORT: "9511" }, {})).toContain(
      "IP_PLUGIN_EXAMPLE_PORT: not allowed when NODE_ENV=production",
    );
    expect(problemsOf({ IP_PLUGIN_EXAMPLE_PORT: "x" }, {})).toContain("must be a port number");
  });
});

describe("with a running plugin", () => {
  let running: Awaited<ReturnType<typeof startExamplePlugin>>;
  beforeAll(async () => {
    running = await startExamplePlugin(0, { token: TOKEN });
  });
  afterAll(async () => {
    await running.close();
  });

  const configured = () => {
    const fs = {
      "/p.json": [{ name: "example", url: running.url, tokenEnv: "IP_T_TOKEN" }],
      "/h.json": [
        { name: "p-checks", kind: "plugin", plugin: "example", port: "checks" },
        { name: "p-metrics", kind: "plugin", plugin: "example", port: "metrics" },
      ],
      "/l.json": { store: { kind: "plugin", name: "plugin-logs", plugin: "example" } },
      "/x.json": { sources: [{ adapter: "plugin", name: "plugin-expiry", plugin: "example" }] },
    };
    const e = {
      ...base,
      ...env,
      IP_HEALTH_SOURCES_FILE: "/h.json",
      IP_LOGS_FILE: "/l.json",
      IP_EXPIRY_FILE: "/x.json",
    };
    return { e, read: files(fs) };
  };

  it("shares one client per plugin across the ports", () => {
    const { e, read } = configured();
    const config = loadConfig(e, read);
    const registry = pluginsFor(config, e);
    expect(pluginsFor(config, e)).toBe(registry);
    expect(registry.client("example")).toBe(registry.client("example"));
    expect(() => registry.client("nope")).toThrow(/not listed in IP_PLUGINS_FILE/);
    const logs = buildLogs(config, { clock: () => new Date(), env: e });
    const expiry = buildExpiry(config, {
      clock: () => new Date(),
      store: undefined as never,
      env: e,
    });
    const healthy = buildHealth(config, { clock: () => new Date(), env: e });
    expect(logs?.service).toBeDefined();
    expect(expiry?.service).toBeDefined();
    expect(healthy?.service).toBeDefined();
  });

  it("start-up does not contact the plugin", async () => {
    const dead = await startExamplePlugin(0);
    const url = dead.url;
    await dead.close();
    const fs = {
      "/p.json": [{ name: "example", url }],
      "/x.json": { sources: [{ adapter: "plugin", name: "p", plugin: "example" }] },
    };
    const e = { ...base, IP_PLUGINS_FILE: "/p.json", IP_EXPIRY_FILE: "/x.json" };
    const config = loadConfig(e, files(fs));
    expect(() =>
      buildExpiry(config, { clock: () => new Date(), store: undefined as never, env: e }),
    ).not.toThrow();
  });

  const harness = (e: Env, fs: Record<string, unknown>) => {
    const out: string[] = [];
    const err: string[] = [];
    const io: RealmIo = {
      env: e,
      read: files(fs),
      writeNew: () => {},
      out: (l) => out.push(l),
      err: (l) => err.push(l),
    };
    return { io, out, err };
  };

  it("plugin-check passes every tool of the example plugin", async () => {
    const { e } = configured();
    const fs = { "/p.json": [{ name: "example", url: running.url, tokenEnv: "IP_T_TOKEN" }] };
    const h = harness({ ...base, ...env }, fs);
    expect(await runRealm(["plugin-check", "example"], h.io)).toBe(0);
    const text = h.out.join("\n");
    for (const tool of [
      "plugin.describe",
      "checks.list",
      "logs.query",
      "logs.count",
      "logs.native",
      "metrics.hosts",
      "metrics.containers",
      "expiry.read",
    ]) {
      expect(text).toMatch(new RegExp(`pass  ${tool.replace(".", "\\.")}  `));
    }
    expect(text).toContain("ok: plugin example passed 8 checks");
    expect(text).not.toContain(TOKEN);
    expect(e.IP_T_TOKEN).toBe(TOKEN);
  });

  it("plugin-check exits 1 and names the failing tool when the token is wrong", async () => {
    const fs = { "/p.json": [{ name: "example", url: running.url, tokenEnv: "IP_T_TOKEN" }] };
    const h = harness({ ...base, ...env, IP_T_TOKEN: "another-token" }, fs);
    expect(await runRealm(["plugin-check", "example"], h.io)).toBe(1);
    const text = h.out.join("\n");
    expect(text).toContain("FAIL  plugin.describe  Forbidden: plugin example refused the token");
    expect(text).not.toContain("another-token");
  });

  it("plugin-check refuses an unknown plugin and reads only the named one", async () => {
    const fs = { "/p.json": [{ name: "example", url: running.url, tokenEnv: "IP_T_TOKEN" }] };
    const h = harness({ ...base, ...env }, fs);
    expect(await runRealm(["plugin-check", "nope"], h.io)).toBe(1);
    expect(h.err.join("\n")).toContain('no plugin "nope" is configured (configured: example)');
    expect(await runRealm(["plugin-check"], harness({ ...base, ...env }, fs).io)).toBe(2);
  });
});
