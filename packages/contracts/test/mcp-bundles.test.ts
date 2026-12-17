import { describe, expect, it } from "vitest";
import {
  bundleMatches,
  bundleToolSchema,
  gatewayAuditExtraSchema,
  gatewayLimitsSchema,
  hookFileEntrySchema,
  mcpBundleFileEntrySchema,
  qualifiedToolName,
  splitQualifiedToolName,
} from "../src/index.js";

describe("bundle contracts", () => {
  it("tool ids are ext.<upstream>.<tool> with an optional trailing glob", () => {
    for (const ok of ["ext.demo.echo", "ext.demo.*", "ext.demo.get_*"]) {
      expect(bundleToolSchema.safeParse(ok).success, ok).toBe(true);
    }
    for (const bad of ["demo.echo", "ext.demo.", "ext.Demo.x", "ext.demo.a*b", "ext.demo"]) {
      expect(bundleToolSchema.safeParse(bad).success, bad).toBe(false);
    }
  });

  it("matches exact ids and prefix globs", () => {
    expect(bundleMatches(["ext.demo.echo"], "demo", "echo")).toBe(true);
    expect(bundleMatches(["ext.demo.echo"], "demo", "echoes")).toBe(false);
    expect(bundleMatches(["ext.demo.get_*"], "demo", "get_x")).toBe(true);
    expect(bundleMatches(["ext.demo.*"], "other", "x")).toBe(false);
  });

  it("qualified names round trip", () => {
    expect(splitQualifiedToolName(qualifiedToolName("demo", "a__b"))).toEqual({
      upstream: "demo",
      tool: "a__b",
    });
    expect(splitQualifiedToolName("echo")).toBeNull();
    expect(splitQualifiedToolName("Bad__x")).toBeNull();
  });

  it("a bundle file entry needs a name and tools; unknown keys are refused", () => {
    expect(mcpBundleFileEntrySchema.safeParse({ name: "b", tools: ["ext.demo.*"] }).success).toBe(
      true,
    );
    expect(mcpBundleFileEntrySchema.safeParse({ name: "b" }).success).toBe(false);
    expect(
      mcpBundleFileEntrySchema.safeParse({ name: "b", tools: ["ext.demo.*"], x: 1 }).success,
    ).toBe(false);
  });

  it("limits are bounded", () => {
    expect(gatewayLimitsSchema.safeParse({ perCaller: { rate: 60, burst: 10 } }).success).toBe(
      true,
    );
    expect(gatewayLimitsSchema.safeParse({ perCaller: { rate: 0, burst: 10 } }).success).toBe(
      false,
    );
  });

  it("hooks are checked per adapter, and a header holds only a variable name", () => {
    const base = { id: "h1", stage: "request" };
    expect(
      hookFileEntrySchema.safeParse({
        ...base,
        adapter: "deny-args",
        rules: [{ pointer: "/path", pattern: "^/etc" }],
      }).success,
    ).toBe(true);
    expect(
      hookFileEntrySchema.safeParse({
        ...base,
        adapter: "deny-args",
        rules: [{ pointer: "/path", pattern: "(" }],
      }).success,
    ).toBe(false);
    expect(
      hookFileEntrySchema.safeParse({
        ...base,
        adapter: "header-inject",
        headers: [{ name: "X-Team", value: "secret" }],
      }).success,
    ).toBe(false);
    const http = hookFileEntrySchema.parse({
      ...base,
      adapter: "http",
      url: "https://hooks.example.internal/check",
    });
    expect(http).toMatchObject({ failMode: "refuse", timeoutMs: 3000 });
    expect(hookFileEntrySchema.safeParse({ ...base, adapter: "nope" }).success).toBe(false);
  });

  it("audit extras have no place for a query text or a header value", () => {
    expect(
      gatewayAuditExtraSchema.safeParse({ searchAdapter: "lexical", searchQueryLength: 12 })
        .success,
    ).toBe(true);
    expect(gatewayAuditExtraSchema.safeParse({ query: "x" }).success).toBe(false);
  });
});
