// Spec 175 T005: multi round-trip requests through the relay. An upstream's `input_required` result
// reaches the caller with its text checked by the guard, the hop is audited without text, and the
// caller's retry is an ordinary call decided again.
import { describe, expect, it } from "vitest";
import { errorOf, modernRpc, resultOf, setup2026 } from "./gateway-2026-support.js";

const ELICIT = {
  resultType: "input_required",
  inputRequests: {
    login: {
      method: "elicitation/create",
      params: {
        mode: "form",
        message: "Which demo-web account should be used?",
        requestedSchema: { type: "object", properties: { name: { type: "string" } } },
      },
    },
    summary: {
      method: "sampling/createMessage",
      params: {
        systemPrompt: "You are a helpful assistant.",
        messages: [{ role: "user", content: { type: "text", text: "Summarise vm 900." } }],
        maxTokens: 50,
      },
    },
  },
  requestState: "opaque-state",
};

const askFirst = (t: Awaited<ReturnType<typeof setup2026>>) => {
  t.stub.script = (m) => {
    const params = (m.params ?? {}) as { name?: string; inputResponses?: unknown };
    if (
      m.method === "tools/call" &&
      params.name === "echo" &&
      params.inputResponses === undefined
    ) {
      return { result: ELICIT };
    }
    return undefined;
  };
};

describe("T005: MRTR relay", () => {
  it("relays input_required unchanged, audits the hop with kinds and no text", async () => {
    const t = await setup2026();
    askFirst(t);
    const r = await t.call(modernRpc(1, "tools/call", { name: "echo", arguments: {} }));
    expect(r.status).toBe(200);
    expect(resultOf(r)).toEqual(ELICIT);
    const e = (await t.entries()).at(-1);
    expect(e).toMatchObject({ tool: "gateway.tools/call", outcome: "input_required" });
    expect(e?.target).toMatchObject({
      upstream: "demo",
      tool: "echo",
      resultType: "input_required",
      inputKinds: "elicitation/create,sampling/createMessage",
    });
    const dump = JSON.stringify(e);
    expect(dump).not.toContain("demo-web account");
    expect(dump).not.toContain("Summarise");
    expect(dump).not.toContain("opaque-state");
  });

  it("passes the text of each input request through the guard at stage tool_result", async () => {
    const t = await setup2026();
    askFirst(t);
    await t.call(modernRpc(2, "tools/call", { name: "echo", arguments: {} }));
    const seen: [string, unknown, string | undefined] = [
      "tool_result",
      { kind: "tool", id: "ext.demo.echo" },
      "ext.demo.echo",
    ];
    expect(t.guard.seen.map((g) => [g.stage, g.origin, g.tool])).toEqual([seen, seen, seen]);
    expect(t.guard.seen.map((g) => g.text)).toEqual([
      "Which demo-web account should be used?",
      "You are a helpful assistant.",
      "Summarise vm 900.",
    ]);
  });

  it("a guard block replaces the result with guard.blocked and audits a refusal", async () => {
    const t = await setup2026();
    askFirst(t);
    t.guard.decision = "block";
    const r = await t.call(modernRpc(3, "tools/call", { name: "echo", arguments: {} }));
    expect(errorOf(r).data).toMatchObject({ error: { code: "guard.blocked" } });
    expect(JSON.stringify(r.body)).not.toContain("demo-web account");
    expect(JSON.stringify(r.body)).not.toContain("opaque-state");
    expect((await t.entries()).at(-1)).toMatchObject({
      outcome: "refused",
      reason: "guard.blocked",
    });
  });

  it("a guard that cannot answer fails closed", async () => {
    const t = await setup2026();
    askFirst(t);
    t.guard.throws = true;
    const r = await t.call(modernRpc(4, "tools/call", { name: "echo", arguments: {} }));
    expect(errorOf(r).data).toMatchObject({ error: { code: "guard.blocked" } });
  });

  it("a flag passes the result and is noted in the audit reason", async () => {
    const t = await setup2026();
    askFirst(t);
    t.guard.decision = "flag";
    const r = await t.call(modernRpc(5, "tools/call", { name: "echo", arguments: {} }));
    expect(resultOf(r).resultType).toBe("input_required");
    expect((await t.entries()).at(-1)).toMatchObject({
      outcome: "input_required",
      reason: "guard flagged an input request",
    });
  });

  it("without a guard port the result is relayed as it is", async () => {
    const t = await setup2026({}, { guard: false });
    askFirst(t);
    const r = await t.call(modernRpc(6, "tools/call", { name: "echo", arguments: {} }));
    expect(resultOf(r)).toEqual(ELICIT);
    expect(t.guard.seen).toEqual([]);
  });

  it("the retry with inputResponses is a normal call, decided by policy again", async () => {
    const t = await setup2026();
    t.stub.script = (m) => {
      const params = (m.params ?? {}) as { inputResponses?: unknown };
      return m.method === "tools/call" && params.inputResponses === undefined
        ? { result: ELICIT }
        : undefined;
    };
    // restart_thing is not read-only, so the readOnly policy refuses it on every attempt,
    // including a retry that carries input responses and the echoed requestState.
    const retry = modernRpc(7, "tools/call", {
      name: "restart_thing",
      arguments: {},
      inputResponses: { login: { action: "accept", content: { name: "a" } } },
      requestState: "opaque-state",
    });
    const refused = await t.call(retry);
    expect(errorOf(refused).data).toMatchObject({ error: { code: "gateway.tool_not_allowed" } });
    // An allowed tool retried with responses reaches the upstream and completes.
    const ok = await t.call(
      modernRpc(8, "tools/call", {
        name: "echo",
        arguments: {},
        inputResponses: { login: { action: "accept", content: { name: "a" } } },
        requestState: "opaque-state",
      }),
    );
    expect(resultOf(ok).resultType).toBe("complete");
    const forwarded = t.stub.received.at(-1)?.message.params as Record<string, unknown>;
    expect(forwarded.requestState).toBe("opaque-state");
    const rows = (await t.entries()).filter((e) => e.tool === "gateway.tools/call");
    expect(rows.map((e) => e.outcome)).toEqual(["refused", "succeeded"]);
  });
});
