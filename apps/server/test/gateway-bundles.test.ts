// Spec 178 D1: a bundle is a named set of gateway tools served as its own MCP endpoint.
import type { McpBundleFileEntry } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { errOf, modernRpc, operator, rpc, setup178, toolNames } from "./gateway-178-support.js";

const pair: McpBundleFileEntry = {
  name: "triage",
  description: "Read tools for triage",
  tools: ["ext.demo.echo", "ext.wiki.get_*"],
};

describe("bundle endpoint", () => {
  it("lists only the bundle's tools, qualified by upstream", async () => {
    const t = await setup178({ bundles: [pair] });
    const r = await t.call(rpc(1, "tools/list"), { bundle: "triage" });
    expect(toolNames(r)).toEqual(["demo__echo", "wiki__get_page"]);
  });

  it("shows a key only the tools of upstreams it reaches", async () => {
    const t = await setup178({ bundles: [pair] });
    const r = await t.call(rpc(1, "tools/list"), { bundle: "triage", key: t.keys.demoOnly.secret });
    expect(toolNames(r)).toEqual(["demo__echo"]);
    const none = await t.call(rpc(2, "tools/list"), { bundle: "triage", key: t.keys.none.secret });
    expect(toolNames(none)).toEqual([]);
  });

  it("maps a qualified call back to the upstream tool and audits the bundle", async () => {
    const t = await setup178({ bundles: [pair] });
    const r = await t.call(rpc(3, "tools/call", { name: "demo__echo", arguments: { a: 1 } }), {
      bundle: "triage",
    });
    expect(r.body).toMatchObject({ id: 3, result: { content: [{ text: "ok" }] } });
    const call = t.demo.received.find((m) => m.message.method === "tools/call");
    expect(call?.message.params).toMatchObject({ name: "echo" });
    const e = (await t.entries()).at(-1);
    expect(e?.target).toMatchObject({ upstream: "demo", tool: "echo", bundle: "triage" });
    expect(e?.outcome).toBe("succeeded");
  });

  it("refuses a tool outside the bundle with gateway.not_in_bundle and never reaches the upstream", async () => {
    const t = await setup178({ bundles: [pair] });
    for (const name of ["demo__stats", "wiki__search_pages", "echo", "nope__x"]) {
      const r = await t.call(rpc(4, "tools/call", { name, arguments: {} }), { bundle: "triage" });
      expect(errOf(r).code, name).toBe(-32602);
      expect(errOf(r).data.error.code, name).toBe("gateway.not_in_bundle");
    }
    expect(t.demo.methods()).not.toContain("tools/call");
    const e = (await t.entries()).at(-1);
    expect(e).toMatchObject({ outcome: "refused", reason: "gateway.not_in_bundle" });
  });

  it("still applies the upstream's tool policy to a tool in the bundle", async () => {
    const t = await setup178({
      bundles: [{ name: "all", tools: ["ext.demo.*"] }],
    });
    const list = await t.call(rpc(1, "tools/list"), { bundle: "all" });
    expect(toolNames(list)).toEqual(["demo__echo", "demo__stats"]);
    const r = await t.call(rpc(2, "tools/call", { name: "demo__restart_thing", arguments: {} }), {
      bundle: "all",
    });
    expect(errOf(r).data.error.code).toBe("gateway.tool_not_allowed");
  });

  it("answers initialize and ping itself", async () => {
    const t = await setup178({ bundles: [pair] });
    const init = await t.call(rpc(1, "initialize", { protocolVersion: "2025-06-18" }), {
      bundle: "triage",
    });
    expect(init.body).toMatchObject({
      result: { capabilities: { tools: {} }, instructions: "Read tools for triage" },
    });
    const ping = await t.call(rpc(2, "ping"), { bundle: "triage" });
    expect(ping.body).toMatchObject({ id: 2, result: {} });
    expect(t.demo.received).toHaveLength(0);
  });

  it("refuses methods a bundle does not serve", async () => {
    const t = await setup178({ bundles: [pair] });
    const r = await t.call(rpc(1, "resources/list"), { bundle: "triage" });
    expect(errOf(r).data.error.code).toBe("gateway.method_not_allowed");
  });

  it("an unknown or disabled bundle is refused like an unknown or disabled upstream", async () => {
    const t = await setup178({ bundles: [{ ...pair, enabled: false }] });
    const off = await t.call(rpc(1, "tools/list"), { bundle: "triage" });
    expect(off.status).toBe(404);
    const unknown = await t.call(rpc(2, "tools/list"), { bundle: "missing" });
    expect(unknown.status).toBe(404);
  });

  it("serves both MCP eras", async () => {
    const t = await setup178({ bundles: [pair], era: "2026" });
    const discover = await t.call(modernRpc(1, "server/discover"), {
      bundle: "triage",
      protocolVersion: "2026-07-28",
    });
    expect(discover.body).toMatchObject({ result: { supportedVersions: ["2026-07-28"] } });
    const list = await t.call(modernRpc(2, "tools/list"), {
      bundle: "triage",
      protocolVersion: "2026-07-28",
    });
    expect(toolNames(list)).toEqual(["demo__echo", "wiki__get_page"]);
    expect(list.body).toMatchObject({ result: { cacheScope: "private" } });
    const call = await t.call(modernRpc(3, "tools/call", { name: "demo__echo", arguments: {} }), {
      bundle: "triage",
      protocolVersion: "2026-07-28",
    });
    expect(call.body).toMatchObject({ id: 3, result: { content: [{ text: "ok" }] } });
    const out = await t.call(modernRpc(4, "tools/call", { name: "demo__stats", arguments: {} }), {
      bundle: "triage",
      protocolVersion: "2026-07-28",
    });
    expect(errOf(out).data.error.code).toBe("gateway.not_in_bundle");
  });
});

describe("bundle registry", () => {
  it("layers app records over the file, disables, and resets with a tombstone", async () => {
    const t = await setup178({ bundles: [pair] });
    const view = await t.bundles.set(operator, "triage", { description: "mine" }, null);
    expect(view).toMatchObject({ description: "mine", version: 1, origin: "file" });
    expect(view.sources.description).toBe("app");
    expect(view.sources.tools).toBe("file");
    const off = await t.bundles.disable(operator, "triage", 1);
    expect(off.enabled).toBe(false);
    const reset = await t.bundles.reset(operator, "triage", 2);
    expect(reset.removed).toMatchObject({ description: "mine", enabled: false });
    expect((await t.bundles.get("triage"))?.enabled).toBe(true);
    await expect(t.bundles.set(operator, "triage", { description: "x" }, 1)).rejects.toMatchObject({
      code: "mcp_bundle.conflict",
    });
  });

  it("creates an app-only bundle and refuses an unknown upstream (422)", async () => {
    const t = await setup178();
    const made = await t.bundles.set(operator, "mine", { tools: ["ext.wiki.*"] }, null);
    expect(made).toMatchObject({ origin: "app", path: "/mcp/gateway/bundle/mine" });
    await expect(
      t.bundles.set(operator, "bad", { tools: ["ext.nowhere.*"] }, null),
    ).rejects.toMatchObject({ code: "mcp_bundle.invalid" });
    await expect(
      t.bundles.set({ kind: "anonymous" }, "x", { tools: ["ext.wiki.*"] }, null),
    ).rejects.toMatchObject({ code: "not-operator" });
    const gone = await t.bundles.reset(operator, "mine", 1);
    expect(gone.bundle).toBeNull();
    expect((await t.bundles.list()).bundles).toEqual([]);
  });
});
