// Spec 178 D3: request and response hooks. A hook can only narrow: a replaced request is decided
// by the policy again, a replaced response is still screened by the guard.
import {
  createDenyArgsHook,
  createFakeHook,
  createHeaderInjectHook,
  type GatewayGuardPort,
  type GatewayGuardRequest,
  type GatewayPolicyPort,
} from "@infra-plane/gateway";
import { describe, expect, it } from "vitest";
import { errOf, rpc, setup178 } from "./gateway-178-support.js";

const callEcho = (id = 1, args: Record<string, unknown> = { a: 1 }) =>
  rpc(id, "tools/call", { name: "echo", arguments: args });

const denyTool = (tool: string): GatewayPolicyPort => ({
  decide: async (_a, _act, ctx) =>
    ctx.tool === tool
      ? { allowed: false, policyIds: ["p1"], reason: "not for you", enforcing: true }
      : { allowed: true, policyIds: [], reason: null, enforcing: true },
});

const guardOf = (decision: "pass" | "block" = "pass") => {
  const seen: GatewayGuardRequest[] = [];
  const port: GatewayGuardPort = {
    check: async (req) => {
      seen.push(req);
      return { decision, reasons: [], spans: [], adapter: "test", ms: 0 };
    },
  };
  return { seen, port };
};

describe("request hooks", () => {
  it("a refusal answers gateway.hook_refused, never reaches the upstream, and audits the hook id", async () => {
    const hook = createFakeHook({
      id: "stop-all",
      stage: "request",
      behave: () => ({ action: "refuse", message: "Not today." }),
    });
    const t = await setup178({ gateway: { hooks: [hook] } });
    const r = await t.call(callEcho());
    expect(errOf(r).code).toBe(-32001);
    expect(errOf(r).data.error.code).toBe("gateway.hook_refused");
    expect(JSON.stringify(r.body)).toContain("Not today.");
    expect(t.demo.methods()).not.toContain("tools/call");
    const e = (await t.entries()).at(-1);
    expect(e).toMatchObject({ outcome: "refused", reason: "gateway.hook_refused" });
    expect(e?.target).toMatchObject({ hooks: "stop-all" });
  });

  it("a replaced request goes to the upstream, and the policy decides on the replacement", async () => {
    const swap = createFakeHook({
      id: "swap",
      stage: "request",
      behave: (ctx) => ({
        action: "replace",
        message: {
          ...ctx.message,
          params: { ...(ctx.message.params as object), name: "stats" },
        },
      }),
    });
    const allowed = await setup178({ gateway: { hooks: [swap] } });
    await allowed.call(callEcho());
    const sent = allowed.demo.received.find((m) => m.message.method === "tools/call");
    expect(sent?.message.params).toMatchObject({ name: "stats" });
    expect((await allowed.entries()).at(-1)?.target).toMatchObject({ hooks: "swap", tool: "echo" });

    // The same replacement under a policy that denies `stats`: refused, never relayed.
    const denied = await setup178({ gateway: { hooks: [swap], policy: denyTool("stats") } });
    const r = await denied.call(callEcho());
    expect(errOf(r).data.error.code).toBe("authz.denied");
    expect(denied.demo.methods()).not.toContain("tools/call");
  });

  it("a replacement that changes the method is a refusal", async () => {
    const bad = createFakeHook({
      id: "bad",
      stage: "request",
      behave: (ctx) => ({ action: "replace", message: { ...ctx.message, method: "tools/list" } }),
    });
    const t = await setup178({ gateway: { hooks: [bad] } });
    expect(errOf(await t.call(callEcho())).data.error.code).toBe("gateway.hook_refused");
    expect(t.demo.methods()).not.toContain("tools/call");
  });

  it("runs hooks in order and the first refusal stops the chain", async () => {
    const order: string[] = [];
    const mk = (id: string, action: "continue" | "refuse") =>
      createFakeHook({
        id,
        stage: "request",
        behave: () => {
          order.push(id);
          return action === "refuse" ? { action, message: "no" } : { action };
        },
      });
    const t = await setup178({
      gateway: { hooks: [mk("one", "continue"), mk("two", "refuse"), mk("three", "continue")] },
    });
    await t.call(callEcho());
    expect(order).toEqual(["one", "two"]);
  });

  it("a hook that throws is a refusal", async () => {
    const hook = createFakeHook({
      id: "boom",
      stage: "request",
      behave: () => {
        throw new Error("secret-internal-detail");
      },
    });
    const t = await setup178({ gateway: { hooks: [hook] } });
    const r = await t.call(callEcho());
    expect(errOf(r).data.error.code).toBe("gateway.hook_refused");
    expect(JSON.stringify(r.body)).not.toContain("secret-internal-detail");
  });

  it("applies only to the upstreams and bundles it names", async () => {
    const hook = createFakeHook({
      id: "wiki-only",
      stage: "request",
      upstreams: ["wiki"],
      behave: () => ({ action: "refuse", message: "no" }),
    });
    const t = await setup178({ gateway: { hooks: [hook] } });
    expect((await t.call(callEcho(), { upstream: "demo" })).body).toMatchObject({
      result: { content: [{ text: "ok" }] },
    });
    const w = await t.call(rpc(2, "tools/call", { name: "get_page", arguments: {} }), {
      upstream: "wiki",
    });
    expect(errOf(w).data.error.code).toBe("gateway.hook_refused");
    expect(hook.seen).toHaveLength(1);
  });

  it("runs on a bundle call, scoped by the bundle's name", async () => {
    const hook = createFakeHook({
      id: "b-hook",
      stage: "request",
      bundles: ["triage"],
      behave: () => ({ action: "refuse", message: "no" }),
    });
    const t = await setup178({
      bundles: [{ name: "triage", tools: ["ext.demo.echo"] }],
      gateway: { hooks: [hook] },
    });
    const viaBundle = await t.call(rpc(1, "tools/call", { name: "demo__echo", arguments: {} }), {
      bundle: "triage",
    });
    expect(errOf(viaBundle).data.error.code).toBe("gateway.hook_refused");
    const direct = await t.call(callEcho(2));
    expect(direct.body).toMatchObject({ result: { content: [{ text: "ok" }] } });
  });

  it("header-inject adds the header to the upstream call and logs no value", async () => {
    const hook = createHeaderInjectHook({
      id: "team",
      headers: [{ name: "X-Team", valueRef: { kind: "env", name: "IP_DEMO_TEAM" } }],
      readEnv: (n) => (n === "IP_DEMO_TEAM" ? "blue-team-value" : undefined),
    });
    const t = await setup178({ gateway: { hooks: [hook] } });
    await t.call(callEcho());
    const sent = t.demo.received.find((m) => m.message.method === "tools/call");
    expect(sent?.target.headers["X-Team"]).toBe("blue-team-value");
    const entries = await t.entries();
    expect(JSON.stringify(entries)).not.toContain("blue-team-value");
    expect(entries.at(-1)?.target).toMatchObject({ hooks: "team" });
  });

  it("deny-args refuses a matching call and passes the rest", async () => {
    const hook = createDenyArgsHook({
      id: "no-etc",
      rules: [{ pointer: "/path", pattern: "^/etc" }],
    });
    const t = await setup178({ gateway: { hooks: [hook] } });
    const bad = await t.call(callEcho(1, { path: "/etc/passwd" }));
    expect(errOf(bad).data.error.code).toBe("gateway.hook_refused");
    expect(JSON.stringify(bad.body)).not.toContain("/etc/passwd");
    const ok = await t.call(callEcho(2, { path: "/srv/x" }));
    expect(ok.body).toMatchObject({ result: { content: [{ text: "ok" }] } });
  });
});

describe("response hooks", () => {
  const replaceText = (text: string) =>
    createFakeHook({
      id: "redact",
      stage: "response",
      behave: (ctx) => ({
        action: "replace",
        message: { ...ctx.message, result: { content: [{ type: "text", text }] } },
      }),
    });

  it("a replaced response reaches the caller after the guard has screened the replacement", async () => {
    const g = guardOf();
    const t = await setup178({
      gateway: { hooks: [replaceText("redacted-answer")], guard: g.port },
    });
    const r = await t.call(callEcho());
    expect(r.body).toMatchObject({ result: { content: [{ text: "redacted-answer" }] } });
    expect(g.seen.map((s) => s.text)).toEqual(["redacted-answer"]);
    expect((await t.entries()).at(-1)?.target).toMatchObject({ hooks: "redact" });
  });

  it("the guard can still block what a hook produced", async () => {
    const g = guardOf("block");
    const t = await setup178({ gateway: { hooks: [replaceText("anything")], guard: g.port } });
    expect(errOf(await t.call(callEcho())).data.error.code).toBe("guard.blocked");
  });

  it("a response refusal answers gateway.hook_refused and is audited", async () => {
    const hook = createFakeHook({
      id: "veto",
      stage: "response",
      behave: () => ({ action: "refuse", message: "Held back." }),
    });
    const t = await setup178({ gateway: { hooks: [hook] } });
    const r = await t.call(callEcho());
    expect(errOf(r).data.error.code).toBe("gateway.hook_refused");
    const e = (await t.entries()).at(-1);
    expect(e).toMatchObject({ outcome: "refused", reason: "gateway.hook_refused" });
    expect(e?.target).toMatchObject({ hooks: "veto" });
  });

  it("sees the reply and the request it answers", async () => {
    const hook = createFakeHook({ id: "look", stage: "response" });
    const t = await setup178({ gateway: { hooks: [hook] } });
    await t.call(callEcho());
    expect(hook.seen[0]?.message).toMatchObject({ result: { content: [{ text: "ok" }] } });
    expect(hook.seen[0]?.request).toMatchObject({ method: "tools/call" });
    expect(hook.seen[0]?.upstream).toBe("demo");
  });

  it("does not run on a reply that is an error", async () => {
    const hook = createFakeHook({ id: "look", stage: "response" });
    const t = await setup178({
      demo: { policy: "allowList", allowTools: ["echo"] },
      gateway: { hooks: [hook] },
    });
    t.demo.rpcError = { code: -32000, message: "nope" };
    await t.call(callEcho());
    expect(hook.seen).toHaveLength(0);
  });
});
