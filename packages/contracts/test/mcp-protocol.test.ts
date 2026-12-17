import { describe, expect, it } from "vitest";
import {
  MCP_META,
  MCP_PROTOCOL_2026,
  MCP_RPC_CODES,
  mcpDiscoverResultSchema,
  mcpEraOf,
  mcpInputRequiredResultSchema,
  mcpTaskHandleSchema,
  parseTraceparent,
  traceContextOf,
} from "../src/index.js";

const withVersion = (version: unknown, method = "tools/list") => ({
  jsonrpc: "2.0",
  id: 1,
  method,
  params: { _meta: { [MCP_META.protocolVersion]: version } },
});

describe("mcp era detection (spec 175 D1)", () => {
  it("a request naming 2026-07-28 in _meta is modern", () => {
    expect(mcpEraOf(withVersion(MCP_PROTOCOL_2026))).toEqual({
      era: "modern",
      version: MCP_PROTOCOL_2026,
    });
  });

  it("server/discover without a version is modern; initialize and ping are legacy", () => {
    expect(mcpEraOf({ jsonrpc: "2.0", id: 1, method: "server/discover" }).era).toBe("modern");
    expect(mcpEraOf({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }).era).toBe(
      "legacy",
    );
    expect(mcpEraOf({ jsonrpc: "2.0", id: 1, method: "ping" }).era).toBe("legacy");
    expect(mcpEraOf({ jsonrpc: "2.0", method: "notifications/initialized" }).era).toBe("legacy");
  });

  it("a known legacy version in _meta stays legacy; an unknown one is unsupported", () => {
    expect(mcpEraOf(withVersion("2025-11-25")).era).toBe("legacy");
    expect(mcpEraOf(withVersion("2099-01-01"))).toEqual({
      era: "unsupported",
      requested: "2099-01-01",
    });
    expect(mcpEraOf(withVersion("1900-01-01", "server/discover")).era).toBe("unsupported");
    expect(mcpEraOf(withVersion(42))).toEqual({ era: "unsupported", requested: "42" });
  });

  it("non-objects are legacy (the existing handling reports them)", () => {
    for (const v of [null, undefined, 3, "x", [], { method: 3 }]) {
      expect(mcpEraOf(v).era).toBe("legacy");
    }
  });
});

describe("mcp 2026 shapes", () => {
  it("codes follow the published allocation", () => {
    expect(MCP_RPC_CODES.headerMismatch).toBe(-32020);
    expect(MCP_RPC_CODES.unsupportedProtocolVersion).toBe(-32022);
  });

  it("a discover result needs versions, capabilities, ttlMs and cacheScope", () => {
    const ok = {
      resultType: "complete",
      supportedVersions: [MCP_PROTOCOL_2026],
      capabilities: { tools: {} },
      ttlMs: 0,
      cacheScope: "private",
    };
    expect(mcpDiscoverResultSchema.safeParse(ok).success).toBe(true);
    expect(mcpDiscoverResultSchema.safeParse({ ...ok, cacheScope: "shared" }).success).toBe(false);
    expect(mcpDiscoverResultSchema.safeParse({ ...ok, ttlMs: -1 }).success).toBe(false);
  });

  it("an input_required result needs inputRequests or requestState", () => {
    const base = { resultType: "input_required" };
    expect(mcpInputRequiredResultSchema.safeParse(base).success).toBe(false);
    expect(mcpInputRequiredResultSchema.safeParse({ ...base, requestState: "s" }).success).toBe(
      true,
    );
    expect(mcpInputRequiredResultSchema.safeParse({ ...base, inputRequests: {} }).success).toBe(
      true,
    );
  });

  it("a task handle is flat with a taskId", () => {
    expect(
      mcpTaskHandleSchema.safeParse({ resultType: "task", taskId: "t1", status: "working" })
        .success,
    ).toBe(true);
    expect(mcpTaskHandleSchema.safeParse({ resultType: "task", status: "working" }).success).toBe(
      false,
    );
  });
});

describe("trace context (spec 175 D8)", () => {
  const tp = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01";
  it("parses a valid traceparent and refuses malformed or all-zero ones", () => {
    expect(parseTraceparent(tp)?.traceId).toBe("0af7651916cd43dd8448eb211c80319c");
    expect(parseTraceparent("00-" + "0".repeat(32) + "-b7ad6b7169203331-01")).toBeNull();
    expect(parseTraceparent("nonsense")).toBeNull();
    expect(parseTraceparent(5)).toBeNull();
  });

  it("_meta wins over the header; the header is the fallback", () => {
    const other = "00-11111111111111111111111111111111-2222222222222222-00";
    const msg = {
      method: "tools/call",
      params: { _meta: { traceparent: tp, tracestate: "a=b" } },
    };
    expect(traceContextOf(msg, { traceparent: other })).toEqual({
      traceparent: tp,
      tracestate: "a=b",
    });
    expect(traceContextOf({ method: "x" }, { traceparent: other, tracestate: "c=d" })).toEqual({
      traceparent: other,
      tracestate: "c=d",
    });
    expect(traceContextOf({ method: "x" }, {})).toBeNull();
    expect(
      traceContextOf({ params: { _meta: { traceparent: "bad" } } }, { traceparent: "worse" }),
    ).toBeNull();
  });
});
