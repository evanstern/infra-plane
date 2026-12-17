import { describe, expect, it } from "vitest";
import {
  createBuiltInHooks,
  createDenyArgsHook,
  createFakeHook,
  createHeaderInjectHook,
  type HookContext,
  hookApplies,
  jsonPointerGet,
} from "../src/index.js";
import { hookContract } from "./contract/index.js";

const call = (args: unknown, tool = "echo"): HookContext => ({
  stage: "request",
  upstream: "demo",
  message: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } },
});

hookContract("fake", async () => ({
  hook: createFakeHook({
    id: "fake-one",
    stage: "request",
    behave: (ctx) =>
      JSON.stringify(ctx.message).includes("block")
        ? { action: "refuse", message: "blocked" }
        : JSON.stringify(ctx.message).includes("swap")
          ? { action: "replace", message: { ...ctx.message, params: { name: "stats" } } }
          : { action: "continue" },
  }),
  cases: [
    { name: "continue", ctx: call({ a: 1 }), expect: "continue" },
    { name: "refuse", ctx: call({ a: "block" }), expect: "refuse" },
    { name: "replace", ctx: call({ a: "swap" }), expect: "replace" },
  ],
  cleanup: async () => undefined,
}));

const SECRET = "tok-super-secret-value";
hookContract("header-inject", async () => ({
  hook: createHeaderInjectHook({
    id: "team-header",
    headers: [{ name: "X-Team", valueRef: { kind: "env", name: "IP_DEMO_TEAM" } }],
    readEnv: (n) => (n === "IP_DEMO_TEAM" ? SECRET : undefined),
  }),
  cases: [{ name: "adds the header", ctx: call({}), expect: "continue" }],
  secret: SECRET,
  cleanup: async () => undefined,
}));

hookContract("header-inject (variable missing)", async () => ({
  hook: createHeaderInjectHook({
    id: "team-header",
    headers: [{ name: "X-Team", valueRef: { kind: "env", name: "IP_DEMO_TEAM" } }],
    readEnv: () => undefined,
  }),
  cases: [{ name: "fails closed", ctx: call({}), expect: "refuse" }],
  cleanup: async () => undefined,
}));

hookContract("deny-args", async () => ({
  hook: createDenyArgsHook({
    id: "no-etc",
    rules: [{ pointer: "/path", pattern: "^/etc/" }],
  }),
  cases: [
    { name: "match", ctx: call({ path: "/etc/passwd" }), expect: "refuse" },
    { name: "no match", ctx: call({ path: "/srv/data" }), expect: "continue" },
    { name: "no such pointer", ctx: call({ other: "/etc/x" }), expect: "continue" },
  ],
  secret: "/etc/passwd",
  cleanup: async () => undefined,
}));

describe("header-inject", () => {
  it("answers the headers for the upstream call, valued from the environment", async () => {
    const hook = createHeaderInjectHook({
      id: "h",
      headers: [{ name: "X-Team", valueRef: { kind: "env", name: "IP_DEMO_TEAM" } }],
      readEnv: () => "blue",
    });
    expect(await hook.run(call({}))).toEqual({ action: "continue", headers: { "X-Team": "blue" } });
  });

  it("names the missing variable and nothing else", async () => {
    const hook = createHeaderInjectHook({
      id: "h",
      headers: [{ name: "X-Team", valueRef: { kind: "env", name: "IP_DEMO_TEAM" } }],
      readEnv: () => undefined,
    });
    expect(await hook.run(call({}))).toEqual({
      action: "refuse",
      message: "Header variable not set: IP_DEMO_TEAM",
    });
  });
});

describe("deny-args", () => {
  it("reads nested pointers, array indexes and non-string values", async () => {
    const hook = createDenyArgsHook({
      id: "d",
      rules: [
        { pointer: "/files/1/name", pattern: "secret" },
        { pointer: "/count", pattern: "^9+$" },
        { pointer: "", pattern: "needle" },
      ],
    });
    expect((await hook.run(call({ files: [{ name: "a" }, { name: "my-secret" }] }))).action).toBe(
      "refuse",
    );
    expect((await hook.run(call({ count: 99 }))).action).toBe("refuse");
    expect((await hook.run(call({ nested: { x: "needle" } }))).action).toBe("refuse");
    expect((await hook.run(call({ files: [{ name: "a" }] }))).action).toBe("continue");
  });

  it("does not echo the matched value", async () => {
    const hook = createDenyArgsHook({ id: "d", rules: [{ pointer: "/p", pattern: "x" }] });
    const r = await hook.run(call({ p: "value-with-x-in-it" }));
    expect(JSON.stringify(r)).not.toContain("value-with-x");
  });
});

describe("pointers and scope", () => {
  it("decodes ~0 and ~1", () => {
    expect(jsonPointerGet({ "a/b": { "~": 1 } }, "/a~1b/~0")).toBe(1);
    expect(jsonPointerGet({}, "/missing")).toBeUndefined();
  });

  it("applies by upstream and bundle", () => {
    expect(hookApplies({}, "demo", undefined)).toBe(true);
    expect(hookApplies({ upstreams: ["wiki"] }, "demo", undefined)).toBe(false);
    expect(hookApplies({ bundles: ["b"] }, "demo", undefined)).toBe(false);
    expect(hookApplies({ bundles: ["b"] }, "demo", "b")).toBe(true);
  });

  it("builds the in-package adapters from file entries", () => {
    const hooks = createBuiltInHooks(
      [
        { id: "a", adapter: "fake", stage: "request", action: "continue" },
        {
          id: "b",
          adapter: "deny-args",
          stage: "request",
          rules: [{ pointer: "/x", pattern: "y" }],
        },
        {
          id: "c",
          adapter: "http",
          stage: "request",
          url: "https://hooks.example.internal/x",
          timeoutMs: 3000,
          failMode: "refuse",
        },
      ],
      () => undefined,
    );
    expect(hooks.map((h) => h.id)).toEqual(["a", "b"]);
  });
});
