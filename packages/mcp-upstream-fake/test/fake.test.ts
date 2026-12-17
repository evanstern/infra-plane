import { afterEach, describe, expect, it } from "vitest";
import {
  createFakeMcpUpstream,
  DEMO_URL,
  demoMcpServer,
  type McpUpstreamControl,
  startMcpUpstreamControl,
} from "../src/index.js";

const target = { name: "demo", url: DEMO_URL, headers: { "X-Test": "1" }, timeoutMs: 1000 };

describe("fake MCP upstream", () => {
  it("records what reached it, with the tool name and the session id", async () => {
    const fake = createFakeMcpUpstream();
    await fake.send(
      target,
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "stats", arguments: {} } },
      { sessionId: "s1" },
    );
    expect(fake.calls).toEqual([
      { method: "tools/call", tool: "stats", headers: { "X-Test": "1" }, sessionId: "s1" },
    ]);
  });

  it("snapshot() lists the tools called, in order (spec 170)", async () => {
    const fake = createFakeMcpUpstream();
    expect(fake.fake).toBe(true);
    expect(fake.snapshot()).toEqual({ toolCalls: [], messages: 0 });
    await fake.send(target, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    await fake.send(target, {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "stats", arguments: {} },
    });
    await fake.send(target, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "echo", arguments: { text: "x" } },
    });
    expect(fake.snapshot()).toEqual({ toolCalls: ["stats", "echo"], messages: 3 });
  });

  it("is down and slow on demand, and reset restores it", async () => {
    const fake = createFakeMcpUpstream();
    fake.setDown(true);
    await expect(
      fake.send(target, { jsonrpc: "2.0", id: 1, method: "ping" }),
    ).rejects.toMatchObject({ code: "unreachable" });
    fake.reset();
    fake.setDelayMs(300);
    await expect(
      fake.send({ ...target, timeoutMs: 50 }, { jsonrpc: "2.0", id: 1, method: "ping" }),
    ).rejects.toMatchObject({ code: "timeout" });
    fake.reset();
    const r = await fake.send(target, { jsonrpc: "2.0", id: 1, method: "ping" });
    expect(r.kind).toBe("response");
  });
});

describe("fake MCP upstream control port", () => {
  let control: McpUpstreamControl | null = null;
  afterEach(async () => {
    await control?.close();
    control = null;
  });

  it("makes the upstream down and slow, and lists the calls", async () => {
    const fake = createFakeMcpUpstream();
    control = await startMcpUpstreamControl(fake, 0);
    const base = `http://127.0.0.1:${control.port}/upstream`;
    expect((await fetch(`${base}/down`, { method: "POST" })).status).toBe(204);
    await expect(
      fake.send(target, { jsonrpc: "2.0", id: 1, method: "ping" }),
    ).rejects.toMatchObject({ code: "unreachable" });
    expect((await fetch(`${base}/down`, { method: "DELETE" })).status).toBe(204);
    expect(
      (
        await fetch(`${base}/slow`, {
          method: "POST",
          body: JSON.stringify({ ms: 20 }),
        })
      ).status,
    ).toBe(204);
    expect((await fetch(`${base}/slow`, { method: "POST", body: "{}" })).status).toBe(400);
    await fetch(`${base}/slow`, { method: "DELETE" });
    await fake.send(target, {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "echo", arguments: { text: "x" } },
    });
    const calls = (await (await fetch(`${base}/calls`)).json()) as {
      calls: { method: string; tool: string | null }[];
    };
    expect(calls.calls).toEqual([{ method: "tools/call", tool: "echo" }]);
    expect((await fetch(`${base}/calls`, { method: "DELETE" })).status).toBe(204);
    expect(fake.calls).toHaveLength(0);
    expect((await fetch(`http://127.0.0.1:${control.port}/other`)).status).toBe(404);
  });
});

describe("fake MCP upstream, 2026-07-28 era (spec 175)", () => {
  const modernTarget = {
    name: "new",
    url: "http://new.example.internal/mcp",
    headers: {},
    timeoutMs: 1000,
  };
  const servers = () => ({ "new.example.internal": { ...demoMcpServer(), era: "2026" as const } });

  it("answers server/discover and stamps resultType; has no initialize or ping", async () => {
    const fake = createFakeMcpUpstream({ servers: servers() });
    const send = async (method: string) => {
      const r = await fake.send(modernTarget, { jsonrpc: "2.0", id: 1, method });
      return r.kind === "response" ? r.message : null;
    };
    expect((await send("server/discover"))?.result).toMatchObject({
      resultType: "complete",
      supportedVersions: ["2026-07-28"],
    });
    expect((await send("tools/list"))?.result).toMatchObject({ resultType: "complete", ttlMs: 0 });
    expect((await send("initialize"))?.error?.code).toBe(-32601);
    expect((await send("ping"))?.error?.code).toBe(-32601);
  });

  it("a 2025 server answers server/discover method-not-found", async () => {
    const fake = createFakeMcpUpstream();
    const r = await fake.send(target, { jsonrpc: "2.0", id: 1, method: "server/discover" });
    expect(r.kind === "response" && r.message.error?.code).toBe(-32601);
  });
});
