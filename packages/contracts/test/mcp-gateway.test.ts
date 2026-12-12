import { describe, expect, it } from "vitest";
import {
  GATEWAY_METHODS,
  isGatewayMethod,
  mcpUpstreamFieldsSchema,
  mcpUpstreamNameSchema,
  mcpUpstreamsFileSchema,
  mcpUpstreamViewSchema,
  upstreamHeaderSchema,
} from "../src/index.js";

describe("mcp gateway contracts", () => {
  it("names are lower-case slugs", () => {
    for (const ok of ["demo", "wiki-2", "a"])
      expect(mcpUpstreamNameSchema.safeParse(ok).success).toBe(true);
    for (const bad of ["Demo", "-x", "a b", "", "x".repeat(41), "a/b"]) {
      expect(mcpUpstreamNameSchema.safeParse(bad).success, bad).toBe(false);
    }
  });

  it("a header names an environment variable and has no place for a value", () => {
    const ok = { name: "Authorization", valueRef: { kind: "env", name: "IP_MCP_TOKEN" } };
    expect(upstreamHeaderSchema.safeParse(ok).success).toBe(true);
    expect(upstreamHeaderSchema.safeParse({ ...ok, value: "secret" }).success).toBe(false);
    expect(
      upstreamHeaderSchema.safeParse({ ...ok, valueRef: { kind: "env", name: "lower" } }).success,
    ).toBe(false);
    expect(
      upstreamHeaderSchema.safeParse({ ...ok, valueRef: { kind: "literal", name: "X" } }).success,
    ).toBe(false);
  });

  it("fields are strict and bounded", () => {
    expect(mcpUpstreamFieldsSchema.safeParse({ policy: "all", timeoutMs: 500 }).success).toBe(true);
    expect(mcpUpstreamFieldsSchema.safeParse({ policy: "everything" }).success).toBe(false);
    expect(mcpUpstreamFieldsSchema.safeParse({ timeoutMs: 1 }).success).toBe(false);
    expect(mcpUpstreamFieldsSchema.safeParse({ url: "ftp://x" }).success).toBe(false);
    expect(mcpUpstreamFieldsSchema.safeParse({ token: "x" }).success).toBe(false);
  });

  it("the file is a bare list or { upstreams } and every entry needs a name and a URL", () => {
    const e = { name: "wiki", url: "http://wiki.example.internal/mcp" };
    expect(mcpUpstreamsFileSchema.safeParse([e]).success).toBe(true);
    expect(mcpUpstreamsFileSchema.safeParse({ upstreams: [e] }).success).toBe(true);
    expect(mcpUpstreamsFileSchema.safeParse([{ name: "wiki" }]).success).toBe(false);
    expect(mcpUpstreamsFileSchema.safeParse({ upstreams: [e], extra: 1 }).success).toBe(false);
  });

  it("the relayed methods are the nine of D6", () => {
    expect(GATEWAY_METHODS).toHaveLength(9);
    expect(isGatewayMethod("tools/call")).toBe(true);
    expect(isGatewayMethod("sampling/createMessage")).toBe(false);
  });

  it("the view has no field for a header value", () => {
    expect(Object.keys(mcpUpstreamViewSchema.shape)).not.toContain("value");
    const header = mcpUpstreamViewSchema.shape.headers.element.shape;
    expect(Object.keys(header).sort()).toEqual(["name", "status", "valueRef"]);
  });
});
