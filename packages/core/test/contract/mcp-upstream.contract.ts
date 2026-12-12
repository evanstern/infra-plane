// Contract suite for McpUpstreamPort (ADR-0070, spec 077 D11). The harness serves the demo server's
// shape: tools `echo` and `stats` (read-only) and `restart_thing` (not), and the resource
// `demo://notes`. Adapters run it against their own server (a fixture MCP server for HTTP).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  isMcpUpstreamError,
  type JsonRpcMessage,
  type McpUpstreamErrorCode,
  type McpUpstreamPort,
  type McpUpstreamTarget,
} from "../../src/index.js";

export interface McpUpstreamHarness {
  readonly port: McpUpstreamPort;
  /** A reachable server with the demo shape. */
  readonly target: McpUpstreamTarget;
  /** A target that cannot be reached. */
  readonly unreachable: McpUpstreamTarget;
  /** A target whose server answers later than its own `timeoutMs`. */
  readonly slow?: McpUpstreamTarget;
  /** A server that refuses a call without `header`; `without` lacks it, `with` carries it. */
  readonly guarded?: {
    readonly without: McpUpstreamTarget;
    readonly with: McpUpstreamTarget;
    /** The header's value, which no error may contain. */
    readonly secret: string;
  };
  cleanup(): Promise<void>;
}

const req = (id: string | number, method: string, params?: unknown): JsonRpcMessage => ({
  jsonrpc: "2.0",
  id,
  method,
  ...(params === undefined ? {} : { params }),
});

const codeOf = (p: Promise<unknown>): Promise<McpUpstreamErrorCode | undefined> =>
  p.then(
    () => undefined,
    (e: unknown) => (isMcpUpstreamError(e) ? e.code : undefined),
  );

export const mcpUpstreamContract = (
  name: string,
  setup: () => Promise<McpUpstreamHarness>,
): void => {
  describe(`McpUpstreamPort contract: ${name}`, () => {
    let h: McpUpstreamHarness;
    beforeAll(async () => {
      h = await setup();
    });
    afterAll(async () => {
      await h.cleanup();
    });

    it("answers initialize with the request's id and a server name", async () => {
      const r = await h.port.send(
        h.target,
        req(1, "initialize", {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "contract", version: "0" },
        }),
      );
      expect(r.kind).toBe("response");
      if (r.kind !== "response") return;
      expect(r.message.id).toBe(1);
      const result = r.message.result as { serverInfo?: { name?: string } };
      expect(typeof result.serverInfo?.name).toBe("string");
    });

    it("accepts a notification without a reply", async () => {
      const r = await h.port.send(h.target, {
        jsonrpc: "2.0",
        method: "notifications/initialized",
      });
      expect(r.kind).toBe("accepted");
    });

    it("lists tools with their annotations", async () => {
      const r = await h.port.send(h.target, req("a", "tools/list"));
      expect(r.kind).toBe("response");
      if (r.kind !== "response") return;
      expect(r.message.id).toBe("a");
      const tools = (r.message.result as { tools: { name: string; annotations?: unknown }[] })
        .tools;
      const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
      expect(Object.keys(byName).sort()).toEqual(["echo", "restart_thing", "stats"]);
      expect(byName.echo?.annotations).toMatchObject({ readOnlyHint: true });
      expect(byName.restart_thing?.annotations).toMatchObject({ readOnlyHint: false });
    });

    it("calls a tool", async () => {
      const r = await h.port.send(
        h.target,
        req(2, "tools/call", { name: "echo", arguments: { text: "hello" } }),
      );
      expect(r.kind).toBe("response");
      if (r.kind !== "response") return;
      const result = r.message.result as { content: { type: string; text: string }[] };
      expect(result.content[0]?.text).toBe("hello");
    });

    it("reads a resource", async () => {
      const r = await h.port.send(h.target, req(3, "resources/read", { uri: "demo://notes" }));
      expect(r.kind).toBe("response");
      if (r.kind !== "response") return;
      const result = r.message.result as { contents: { uri: string }[] };
      expect(result.contents[0]?.uri).toBe("demo://notes");
    });

    it("returns the server's JSON-RPC error as a reply, not a failure", async () => {
      const r = await h.port.send(h.target, req(4, "nonsense/method"));
      expect(r.kind).toBe("response");
      if (r.kind !== "response") return;
      expect(r.message.id).toBe(4);
      expect(r.message.error?.code).toBe(-32601);
    });

    it("throws McpUpstreamError(unreachable) when the server cannot be reached", async () => {
      expect(await codeOf(h.port.send(h.unreachable, req(5, "ping")))).toBe("unreachable");
    });

    it("throws McpUpstreamError(timeout) within the target's timeout", async () => {
      if (!h.slow) return;
      const started = Date.now();
      expect(await codeOf(h.port.send(h.slow, req(6, "ping")))).toBe("timeout");
      expect(Date.now() - started).toBeLessThan(h.slow.timeoutMs + 1500);
    });

    it("passes headers to the server and never puts their values in an error", async () => {
      if (!h.guarded) return;
      const err = await h.port.send(h.guarded.without, req(7, "ping")).then(
        () => null,
        (e: unknown) => e,
      );
      expect(isMcpUpstreamError(err)).toBe(true);
      expect(String((err as Error).message)).not.toContain(h.guarded.secret);
      const ok = await h.port.send(h.guarded.with, req(8, "ping"));
      expect(ok.kind).toBe("response");
    });
  });
};
