// Spec 175 T006: a task handle belongs to the caller it was returned to.
import { describe, expect, it } from "vitest";
import { errorOf, modernRpc, resultOf, setup2026 } from "./gateway-2026-support.js";

const HANDLE = "task-9f2c-demo";

const withTask = (t: Awaited<ReturnType<typeof setup2026>>, ttlMs: number | null = 60_000) => {
  t.stub.script = (m) => {
    if (m.method === "tools/call") {
      return {
        result: {
          resultType: "task",
          taskId: HANDLE,
          status: "working",
          ttlMs,
          pollIntervalMs: 500,
        },
      };
    }
    if (m.method === "tasks/get") {
      return { result: { resultType: "complete", taskId: HANDLE, status: "working" } };
    }
    if (m.method === "tasks/update") return { result: { resultType: "complete" } };
    return undefined;
  };
};

const get = (id: number, taskId = HANDLE) => modernRpc(id, "tasks/get", { taskId });

describe("T006: task handles bound to the caller", () => {
  it("passes the handle through unchanged and lets its caller poll and update it", async () => {
    const t = await setup2026();
    withTask(t);
    const started = await t.call(modernRpc(1, "tools/call", { name: "echo", arguments: {} }));
    expect(resultOf(started)).toMatchObject({ resultType: "task", taskId: HANDLE });
    const polled = await t.call(get(2), { headers: { mcpName: null } });
    expect(resultOf(polled)).toMatchObject({ taskId: HANDLE, status: "working" });
    const updated = await t.call(
      modernRpc(3, "tasks/update", { taskId: HANDLE, inputResponses: {} }),
    );
    expect(resultOf(updated).resultType).toBe("complete");
    expect(t.stub.methods()).toEqual(
      expect.arrayContaining(["tools/call", "tasks/get", "tasks/update"]),
    );
  });

  it("refuses another caller on tasks/get and tasks/update, audited, upstream untouched", async () => {
    const t = await setup2026();
    withTask(t);
    await t.call(modernRpc(1, "tools/call", { name: "echo", arguments: {} }));
    const before = t.stub.methods().length;
    const r = await t.call(get(2), { key: t.keys.bob.secret });
    expect(errorOf(r).data).toMatchObject({ error: { code: "gateway.task_not_yours" } });
    const u = await t.call(modernRpc(3, "tasks/update", { taskId: HANDLE, inputResponses: {} }), {
      key: t.keys.bob.secret,
    });
    expect(errorOf(u).data).toMatchObject({ error: { code: "gateway.task_not_yours" } });
    expect(t.stub.methods().length).toBe(before);
    const rows = (await t.entries()).filter((e) => e.tool.startsWith("gateway.tasks/"));
    expect(rows.map((e) => [e.actor, e.outcome, e.reason])).toEqual([
      [{ kind: "agent", keyId: t.keys.bob.key.id }, "refused", "gateway.task_not_yours"],
      [{ kind: "agent", keyId: t.keys.bob.key.id }, "refused", "gateway.task_not_yours"],
    ]);
    // The handle is not in the audit row.
    expect(JSON.stringify(rows)).not.toContain(HANDLE);
  });

  it("a handle nobody was given is refused the same way", async () => {
    const t = await setup2026();
    withTask(t);
    const r = await t.call(get(1, "guessed-handle"));
    expect(errorOf(r).data).toMatchObject({ error: { code: "gateway.task_not_yours" } });
  });

  it("the same handle for the same caller twice keeps working", async () => {
    const t = await setup2026();
    withTask(t);
    await t.call(modernRpc(1, "tools/call", { name: "echo", arguments: {} }));
    await t.call(modernRpc(2, "tools/call", { name: "echo", arguments: {} }));
    expect(resultOf(await t.call(get(3))).status).toBe("working");
  });

  it("a gateway with no task store does not hand on a handle", async () => {
    const t = await setup2026();
    withTask(t);
    // Rebuild the gateway without a task store.
    const { createGateway } = await import("@infra-plane/gateway");
    const { createAgentKeyCallerAuth } = await import("../src/gateway-caller-auth.js");
    const { createAgentKeyService, createAuditService } = await import("@infra-plane/core");
    const clock = () => new Date("2026-12-17T12:00:00.000Z");
    const keys = createAgentKeyService(t.store, clock);
    const k = await keys.create("agent-carol", "op", null, ["demo"]);
    const bare = createGateway({
      callerAuth: createAgentKeyCallerAuth(keys),
      upstreams: t.upstreams,
      adapters: { http: t.stub },
      audit: createAuditService(t.store, clock),
      clock,
      readEnv: () => undefined,
    });
    const r = await bare.handle({
      httpMethod: "POST",
      authorization: `Bearer ${k.secret}`,
      hasSessionCookie: false,
      upstream: "demo",
      body: modernRpc(1, "tools/call", { name: "echo", arguments: {} }),
      protocolVersion: "2026-07-28",
      mcpMethod: "tools/call",
      mcpName: "echo",
    });
    expect(errorOf(r).data).toMatchObject({ error: { code: "gateway.upstream_error" } });
  });
});
