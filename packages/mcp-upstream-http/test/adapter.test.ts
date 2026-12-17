import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHttpMcpUpstream, parseSse } from "../src/index.js";
import { type McpFixture, SECRET, startMcpFixture } from "./fixtures/mcp-fixture-server.js";

let fx: McpFixture;
beforeAll(async () => {
  fx = await startMcpFixture();
});
afterAll(async () => {
  await fx.close();
});

const port = createHttpMcpUpstream();
const at = (path: string, headers: Record<string, string> = {}, timeoutMs = 2000) => ({
  name: "fixture",
  url: `${fx.url}${path}`,
  headers,
  timeoutMs,
});
const ping = { jsonrpc: "2.0" as const, id: 7, method: "ping" };

describe("mcp-upstream-http", () => {
  it("returns the matching response from an SSE stream and drops other events", async () => {
    for (const path of ["/sse", "/sse-noise"]) {
      const r = await port.send(at(path), ping);
      expect(r).toMatchObject({ kind: "response", message: { id: 7, result: {} } });
    }
  });

  it("sends the headers, the session id and the protocol version it was given", async () => {
    await port.send(at("/json", { "X-Api": "abc" }), ping, {
      sessionId: "s-9",
      protocolVersion: "2025-06-18",
    });
    const h = fx.lastHeaders();
    expect(h["x-api"]).toBe("abc");
    expect(h["mcp-session-id"]).toBe("s-9");
    expect(h["mcp-protocol-version"]).toBe("2025-06-18");
    expect(String(h.accept)).toContain("text/event-stream");
  });

  it("hands back the upstream's session id", async () => {
    const r = await port.send(at("/session"), ping);
    expect(r).toMatchObject({ kind: "response", sessionId: "sess-1" });
  });

  it("treats HTTP 202 as accepted", async () => {
    const r = await port.send(at("/json"), { jsonrpc: "2.0", method: "notifications/initialized" });
    expect(r.kind).toBe("accepted");
  });

  it("relays a JSON-RPC error body even on an HTTP error status", async () => {
    const r = await port.send(at("/rpc-error"), ping);
    expect(r).toMatchObject({ kind: "response", message: { error: { code: -32603 } } });
  });

  it("fails with a safe message on an empty error, a non-JSON body and a redirect", async () => {
    for (const path of ["/empty", "/garbage", "/redirect", "/nowhere"]) {
      const err = await port.send(at(path, { Authorization: `Bearer ${SECRET}` }), ping).then(
        () => null,
        (e: unknown) => e as Error,
      );
      expect(err, path).not.toBeNull();
      expect(err?.message).not.toContain(SECRET);
      expect(err?.message).not.toContain(fx.url);
    }
  });

  it("parses SSE data lines", () => {
    expect(parseSse('data: {"a":1}\n\ndata: x\n\n:c\n\ndata: {"b":\ndata: 2}\n\n')).toEqual([
      { a: 1 },
      { b: 2 },
    ]);
  });
});

describe("2026-07-28 messages (spec 175 D9)", () => {
  const META = {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
    "io.modelcontextprotocol/clientCapabilities": {},
  };

  it("sets MCP-Protocol-Version, Mcp-Method and Mcp-Name and sends no session id", async () => {
    await port.send(
      at("/json"),
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "echo", arguments: {}, _meta: META },
      },
      { sessionId: "s-9", protocolVersion: "2025-06-18" },
    );
    const h = fx.lastHeaders();
    expect(h["mcp-protocol-version"]).toBe("2026-07-28");
    expect(h["mcp-method"]).toBe("tools/call");
    expect(h["mcp-name"]).toBe("echo");
    expect(h["mcp-session-id"]).toBeUndefined();
  });

  it("names resources/read by uri and omits Mcp-Name for methods without one", async () => {
    await port.send(at("/json"), {
      jsonrpc: "2.0",
      id: 2,
      method: "resources/read",
      params: { uri: "demo://notes", _meta: META },
    });
    expect(fx.lastHeaders()["mcp-name"]).toBe("demo://notes");
    await port.send(at("/json"), {
      jsonrpc: "2.0",
      id: 3,
      method: "server/discover",
      params: { _meta: META },
    });
    expect(fx.lastHeaders()["mcp-method"]).toBe("server/discover");
    expect(fx.lastHeaders()["mcp-name"]).toBeUndefined();
  });

  it("base64-encodes a name that is not plain ASCII, and one that looks like the sentinel", async () => {
    const send = (name: string) =>
      port.send(at("/json"), {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name, arguments: {}, _meta: META },
      });
    await send("caf\u00e9");
    expect(fx.lastHeaders()["mcp-name"]).toBe(
      `=?base64?${Buffer.from("caf\u00e9", "utf8").toString("base64")}?=`,
    );
    await send("=?base64?x?=");
    expect(fx.lastHeaders()["mcp-name"]).toMatch(/^=\?base64\?.+\?=$/);
    expect(fx.lastHeaders()["mcp-name"]).not.toBe("=?base64?x?=");
  });

  it("a message with no 2026 _meta gets none of these headers", async () => {
    await port.send(at("/json"), {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "echo", arguments: {} },
    });
    const h = fx.lastHeaders();
    expect(h["mcp-method"]).toBeUndefined();
    expect(h["mcp-name"]).toBeUndefined();
  });
});
