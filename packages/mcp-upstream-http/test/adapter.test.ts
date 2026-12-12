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
