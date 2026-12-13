import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterEach, describe, expect, it } from "vitest";
import { createPluginServer, PluginFailure, type RunningPlugin } from "../src/index.js";

const running: RunningPlugin[] = [];
afterEach(async () => {
  await Promise.all(running.splice(0).map((r) => r.close()));
});

const connect = async (url: string, token?: string): Promise<Client> => {
  const c = new Client({ name: "test", version: "0.0.0" });
  await c.connect(
    new StreamableHTTPClientTransport(new URL(url), {
      ...(token ? { authProvider: { token: async () => token } } : {}),
    }),
  );
  return c;
};

const start = async (hosts: () => Promise<unknown>, token?: string) => {
  const server = createPluginServer({
    name: "kit-test",
    version: "1.0.0",
    token,
    metrics: { capabilities: { containers: false }, hosts: hosts as never },
  });
  const r = await server.listen(0);
  running.push(r);
  return r;
};

describe("plugin-kit", () => {
  it("serves plugin.describe built from the handlers", async () => {
    const r = await start(async () => ({ hosts: [] }));
    const c = await connect(r.url);
    const res = await c.callTool({ name: "plugin.describe", arguments: {} });
    expect(res.structuredContent).toEqual({
      protocol: 1,
      name: "kit-test",
      version: "1.0.0",
      ports: [{ port: "metrics", capabilities: { containers: false } }],
    });
    const tools = (await c.listTools()).tools.map((t) => t.name).sort();
    expect(tools).toEqual(["metrics.hosts", "plugin.describe"]);
    await c.close();
  });

  it("validates a handler's output before it leaves, naming the field and not the value", async () => {
    const r = await start(async () => ({
      hosts: [
        {
          id: "a",
          name: "a",
          status: "sideways-secret-value",
          cpuPct: null,
          memPct: null,
          diskPct: null,
          at: "2026-01-01T00:00:00Z",
        },
      ],
    }));
    const c = await connect(r.url);
    const res = await c.callTool({ name: "metrics.hosts", arguments: {} });
    expect(res.isError).toBe(true);
    const e = res.structuredContent as { code: string; message: string };
    expect(e.code).toBe("Invalid");
    expect(e.message).toContain("metrics.hosts");
    expect(e.message).toContain("hosts.0.status");
    expect(JSON.stringify(res)).not.toContain("sideways-secret-value");
    await c.close();
  });

  it("turns a PluginFailure into an error result and a crash into a generic one", async () => {
    const r = await start(async () => {
      throw new PluginFailure("Forbidden", "the monitor refused the plugin's key");
    });
    const c = await connect(r.url);
    const res = await c.callTool({ name: "metrics.hosts", arguments: {} });
    expect(res.isError).toBe(true);
    expect(res.structuredContent).toEqual({
      code: "Forbidden",
      message: "the monitor refused the plugin's key",
    });
    await c.close();
    const r2 = await start(async () => {
      throw new Error("db password hunter2 wrong");
    });
    const c2 = await connect(r2.url);
    const res2 = await c2.callTool({ name: "metrics.hosts", arguments: {} });
    expect(JSON.stringify(res2)).not.toContain("hunter2");
    expect((res2.structuredContent as { code: string }).code).toBe("Unreachable");
    await c2.close();
  });

  it("answers 401 without the bearer token and serves with it", async () => {
    const r = await start(async () => ({ hosts: [] }), "kit-test-token");
    const bare = await fetch(r.url, { method: "POST", body: "{}" });
    expect(bare.status).toBe(401);
    const c = await connect(r.url, "kit-test-token");
    const res = await c.callTool({ name: "metrics.hosts", arguments: {} });
    expect(res.structuredContent).toEqual({ hosts: [] });
    await c.close();
  });

  it("refuses to start when a declared capability has no handler", () => {
    expect(() =>
      createPluginServer({
        name: "x",
        version: "1",
        metrics: { capabilities: { containers: true }, hosts: async () => ({ hosts: [] }) },
      }),
    ).toThrow(/containers/);
  });
});
