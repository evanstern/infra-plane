// Spec 126 D8: GET /api/plugins lists the configured plugins with the ports each fills, and
// POST /api/plugins/:name/check runs plugin.describe. Operator only, audited as reads, and no
// token or payload anywhere in a response or an audit entry. The plugin is the example plugin.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pluginCheckSchema, pluginsViewSchema } from "@infra-plane/contracts";
import { startExamplePlugin } from "@infra-plane/plugin-example";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const TOKEN = "plugins-api-test-token-not-real";
let h: Harness;
let plugin: Awaited<ReturnType<typeof startExamplePlugin>>;
const sessions: Record<string, { cookie: string; csrf: string }> = {};

const open = async (user: string): Promise<void> => {
  const cookie = (await signIn(h, `${user}@example.internal`)).cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  sessions[user] = { cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};

const call = (user: string, method: string, path: string) =>
  h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${sessions[user]?.cookie}`,
      origin: ORIGIN,
      "x-csrf-token": sessions[user]?.csrf ?? "",
    },
  });

beforeAll(async () => {
  plugin = await startExamplePlugin(0, { token: TOKEN });
  // The wiring reads a plugin's token from the process environment, as production does.
  process.env.IP_TEST_PLUGIN_TOKEN = TOKEN;
  const dir = mkdtempSync(join(tmpdir(), "plugins-api-"));
  const file = join(dir, "realm.json");
  writeFileSync(
    file,
    JSON.stringify({
      version: 1,
      settings: { IP_AUTHZ: "cedar", IP_AUDIT_READ_WINDOW_SEC: 0 },
      plugins: [
        { name: "example", url: plugin.url, tokenEnv: "IP_TEST_PLUGIN_TOKEN" },
        { name: "idle", url: "http://idle.example.internal:9/mcp" },
      ],
      expiry: { sources: [{ adapter: "plugin", name: "plugin-expiry", plugin: "example" }] },
      authzBindings: [
        { principal: { kind: "user", id: "fake-viewer" }, role: "viewer", scope: "all" },
      ],
    }),
  );
  h = await startHarness({
    configEnv: { IP_REALM_FILE: file, IP_TEST_PLUGIN_TOKEN: TOKEN },
  });
  await open("operator");
  await open("viewer");
});
afterAll(async () => {
  await h.close();
  await plugin.close();
  delete process.env.IP_TEST_PLUGIN_TOKEN;
});

describe("/api/plugins", () => {
  it("lists each plugin with its host and the sources that use it, never a token or a path", async () => {
    const res = await call("operator", "GET", "/api/plugins");
    expect(res.status).toBe(200);
    const text = await res.text();
    const view = pluginsViewSchema.parse(JSON.parse(text));
    expect(view.plugins.map((p) => p.name)).toEqual(["example", "idle"]);
    expect(view.plugins[0]).toMatchObject({
      host: new URL(plugin.url).host,
      usedBy: [{ port: "expiry", source: "plugin-expiry" }],
      lastCheck: null,
    });
    expect(view.plugins[1]?.usedBy).toEqual([]);
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain("/mcp");
  });

  it("Check describes the plugin, is audited as a read, and is remembered", async () => {
    const res = await call("operator", "POST", "/api/plugins/example/check");
    expect(res.status).toBe(200);
    const text = await res.text();
    const check = pluginCheckSchema.parse(JSON.parse(text));
    expect(check).toMatchObject({
      ok: true,
      pluginName: "example",
      version: "1.0.0",
      protocol: 1,
      error: null,
    });
    expect(check.ports).toEqual(["checks", "logs", "metrics", "expiry"]);
    const entries = await h.audits();
    const entry = entries.find((e) => e.tool === "plugin.check");
    expect(entry).toMatchObject({
      kind: "read",
      outcome: "succeeded",
      target: { plugin: "example" },
    });
    expect(JSON.stringify(entries)).not.toContain(TOKEN);
    const again = pluginsViewSchema.parse(
      await (await call("operator", "GET", "/api/plugins")).json(),
    );
    expect(again.plugins[0]?.lastCheck).toMatchObject({ ok: true, version: "1.0.0" });
  });

  it("Check reports a plugin that cannot be reached by name, without a payload", async () => {
    const res = await call("operator", "POST", "/api/plugins/idle/check");
    expect(res.status).toBe(200);
    const check = pluginCheckSchema.parse(await res.json());
    expect(check.ok).toBe(false);
    expect(check.error).toContain("plugin idle");
    expect(check.version).toBeNull();
  });

  it("answers 404 for a plugin that is not configured", async () => {
    expect((await call("operator", "POST", "/api/plugins/nope/check")).status).toBe(404);
  });

  it("is operator only: a viewer gets 403", async () => {
    expect((await call("viewer", "GET", "/api/plugins")).status).toBe(403);
    expect((await call("viewer", "POST", "/api/plugins/example/check")).status).toBe(403);
  });
});
