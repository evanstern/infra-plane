import { describe, expect, it } from "vitest";
import {
  PLUGIN_LIMITS,
  PLUGIN_REQUIRED_TOOLS,
  PLUGIN_TOOL_NAMES,
  PLUGIN_TOOLS,
  pluginDescribeSchema,
  pluginErrorSchema,
  wireCheckSchema,
  wireDateSchema,
} from "../src/index.js";

describe("plugin protocol schemas", () => {
  it("names every tool <port>.<method> and requires only known tools", () => {
    for (const name of PLUGIN_TOOL_NAMES)
      expect(name).toMatch(/^(plugin|checks|logs|metrics|expiry)\.[a-z]+$/);
    for (const tools of Object.values(PLUGIN_REQUIRED_TOOLS))
      for (const t of tools) expect(PLUGIN_TOOLS[t]).toBeDefined();
  });

  it("accepts a describe and refuses another protocol version", () => {
    const ok = {
      protocol: 1,
      name: "example",
      version: "1.0.0",
      ports: [{ port: "metrics", capabilities: { containers: true } }],
    };
    expect(pluginDescribeSchema.parse(ok)).toEqual(ok);
    expect(pluginDescribeSchema.safeParse({ ...ok, protocol: 2 }).success).toBe(false);
    expect(
      pluginDescribeSchema.safeParse({ ...ok, ports: [{ port: "metrics", capabilities: {} }] })
        .success,
    ).toBe(false);
  });

  it("takes ISO dates with an offset only", () => {
    expect(wireDateSchema.safeParse("2026-01-01T00:00:00.000Z").success).toBe(true);
    expect(wireDateSchema.safeParse("yesterday").success).toBe(false);
  });

  it("round-trips an error result and refuses an unknown code", () => {
    const e = { code: "Forbidden", message: "refused" };
    expect(pluginErrorSchema.parse(e)).toEqual(e);
    expect(pluginErrorSchema.safeParse({ code: "Boom", message: "x" }).success).toBe(false);
  });

  it("caps a check's results at the port maximum", () => {
    const result = {
      at: "2026-01-01T00:00:00Z",
      success: true,
      durationMs: 1,
      failedConditions: [],
      error: null,
    };
    const check = (n: number) => ({
      id: "a",
      group: null,
      name: "a",
      kind: "http",
      intervalSec: 60,
      results: Array.from({ length: n }, () => result),
    });
    expect(wireCheckSchema.safeParse(check(PLUGIN_LIMITS.resultsPerCheck)).success).toBe(true);
    expect(wireCheckSchema.safeParse(check(PLUGIN_LIMITS.resultsPerCheck + 1)).success).toBe(false);
  });
});
