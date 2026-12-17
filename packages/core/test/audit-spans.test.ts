// Spec 123 T002: the projection of audit rows to spans. Rows come from the real audit service, so
// every hash is a real chain hash. The clock is injected: the test is the same at any hour.
import { describe, expect, it } from "vitest";
import { createAuditService } from "../src/app/audit-service.js";
import { projectAuditSpans, projectTraces, toOtlpJson } from "../src/app/audit-spans.js";
import type { AuditEntry } from "../src/domain/audit.js";
import { AUDIT_SEMCONV_VERSION } from "../src/ports/audit-span-exporter.js";
import { createMiniStore } from "./support/mini-store.js";

const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;

const setup = () => {
  const store = createMiniStore();
  let t = Date.parse("2026-12-12T12:00:00.000Z");
  const clock = () => {
    t += 1000;
    return new Date(t);
  };
  const audit = createAuditService(store, clock, { readWindowSec: 0 });
  return { audit };
};

const tool = (
  audit: ReturnType<typeof setup>["audit"],
  name: string,
  extra: Partial<Parameters<ReturnType<typeof setup>["audit"]["record"]>[0]> = {},
) =>
  audit.record({
    actor: operator,
    surface: "ui",
    tool: name,
    kind: "read",
    outcome: "succeeded",
    ...extra,
  });

const turn = { via: "assistant", conversationId: "conv-1", turnId: "turn-1" } as const;

describe("audit spans: grouping", () => {
  it("makes one trace of four spans from a turn with three tool calls", async () => {
    const { audit } = setup();
    const rows: AuditEntry[] = [];
    rows.push(await tool(audit, "list_vms", { ...turn, args: { node: "n1" } }));
    rows.push(await tool(audit, "get_vm", { ...turn, target: { vmid: 9001 } }));
    rows.push(await tool(audit, "query_audit", { ...turn, outcome: "refused", reason: "nope" }));
    const traces = projectTraces(rows);
    expect(traces).toHaveLength(1);
    const spans = traces[0]?.spans ?? [];
    expect(spans).toHaveLength(4);
    const [root, ...children] = spans;
    expect(root?.name).toBe("invoke_agent infra-plane");
    expect(root?.parentSpanId).toBeNull();
    expect(root?.attributes["gen_ai.operation.name"]).toBe("invoke_agent");
    expect(root?.attributes["gen_ai.conversation.id"]).toBe("conv-1");
    expect(new Set(spans.map((s) => s.traceId)).size).toBe(1);
    expect(children.map((c) => c.name)).toEqual([
      "execute_tool list_vms",
      "execute_tool get_vm",
      "execute_tool query_audit",
    ]);
    for (const c of children) {
      expect(c.parentSpanId).toBe(root?.spanId);
      expect(c.attributes["gen_ai.operation.name"]).toBe("execute_tool");
    }
    expect(children[0]?.attributes["gen_ai.tool.name"]).toBe("list_vms");
    expect(children[0]?.status.code).toBe("ok");
    expect(children[2]?.status.code).toBe("error");
    expect(children[2]?.attributes["infra_plane.reason"]).toBe("nope");
    expect(children[1]?.attributes["infra_plane.vmid"]).toBe(9001);
  });

  it("makes one trace of a plan lifecycle, named for its action", async () => {
    const { audit } = setup();
    const rows = [
      await tool(audit, "plan_change", {
        kind: "change",
        planId: "plan-1",
        args: { action: "snapshot.create" },
      }),
      await tool(audit, "approve", { kind: "change", planId: "plan-1" }),
      await tool(audit, "apply_change.outcome", { kind: "change", planId: "plan-1" }),
    ];
    const traces = projectTraces(rows);
    expect(traces).toHaveLength(1);
    const spans = traces[0]?.spans ?? [];
    expect(spans).toHaveLength(4);
    expect(spans[0]?.name).toBe("plan snapshot.create");
    expect(spans.slice(1).map((s) => s.name)).toEqual([
      "plan_change",
      "approve",
      "apply_change.outcome",
    ]);
    expect(spans.every((s) => s.attributes["infra_plane.plan_id"] === "plan-1")).toBe(true);
  });

  it("makes a single-span trace of any other row", async () => {
    const { audit } = setup();
    const a = await tool(audit, "list_vms");
    const b = await tool(audit, "list_vms");
    const traces = projectTraces([a, b]);
    expect(traces).toHaveLength(2);
    expect(traces.every((t) => t.spans.length === 1)).toBe(true);
    expect(traces[0]?.traceId).not.toBe(traces[1]?.traceId);
  });

  it("puts a turn that has a plan under the turn, not the plan", async () => {
    const { audit } = setup();
    const row = await tool(audit, "plan_change", { ...turn, planId: "plan-1", kind: "change" });
    expect(projectTraces([row])[0]?.trace.kind).toBe("turn");
  });
});

describe("audit spans: determinism and the chain", () => {
  it("gives the same ids on every run, whatever the input order", async () => {
    const { audit } = setup();
    const rows = [
      await tool(audit, "a", turn),
      await tool(audit, "b", turn),
      await tool(audit, "c"),
    ];
    const one = projectAuditSpans(rows);
    const two = projectAuditSpans([...rows].reverse());
    expect(two.map((s) => [s.traceId, s.spanId])).toEqual(one.map((s) => [s.traceId, s.spanId]));
    for (const s of one) {
      expect(s.traceId).toMatch(/^[0-9a-f]{32}$/);
      expect(s.spanId).toMatch(/^[0-9a-f]{16}$/);
    }
  });

  it("carries the seq and hash of its row on every span", async () => {
    const { audit } = setup();
    const rows = [await tool(audit, "a", turn), await tool(audit, "b", turn)];
    const spans = projectAuditSpans(rows);
    const bySeq = new Map(rows.map((r) => [r.seq, r.hash]));
    for (const s of spans) {
      const seq = s.attributes["infra_plane.audit.seq"] as number;
      expect(bySeq.get(seq)).toBe(s.attributes["infra_plane.audit.hash"]);
    }
    // A child's span id is the start of its row's hash.
    expect(spans[1]?.spanId).toBe(rows[0]?.hash.slice(0, 16));
  });
});

describe("audit spans: content", () => {
  it("leaves tool arguments out by default and adds them only on request", async () => {
    const { audit } = setup();
    const row = await tool(audit, "get_vm", { ...turn, args: { vmid: 9001, note: "hello" } });
    const off = projectAuditSpans([row]);
    expect(JSON.stringify(off)).not.toContain("hello");
    const on = projectAuditSpans([row], { includeArgs: true });
    expect(JSON.stringify(on)).toContain("hello");
    expect(on[1]?.attributes["infra_plane.args"]).toBe('{"note":"hello","vmid":9001}');
  });

  it("never exports a secret the audit service redacted", async () => {
    const { audit } = setup();
    const row = await tool(audit, "x", { args: { token: "super-secret-value" } });
    expect(JSON.stringify(projectAuditSpans([row], { includeArgs: true }))).not.toContain(
      "super-secret-value",
    );
  });
});

describe("audit spans: OTLP JSON", () => {
  it("is the shape a collector takes, with the pinned semconv version", async () => {
    const { audit } = setup();
    const rows = [await tool(audit, "a", turn)];
    const body = toOtlpJson(projectAuditSpans(rows)) as {
      resourceSpans: {
        resource: { attributes: { key: string; value: Record<string, string> }[] };
        scopeSpans: { scope: { version: string }; spans: Record<string, unknown>[] }[];
      }[];
    };
    const rs = body.resourceSpans[0];
    expect(rs?.resource.attributes.find((a) => a.key === "service.name")?.value.stringValue).toBe(
      "infra-plane",
    );
    expect(rs?.scopeSpans[0]?.scope.version).toBe(AUDIT_SEMCONV_VERSION);
    const spans = rs?.scopeSpans[0]?.spans ?? [];
    expect(spans).toHaveLength(2);
    const child = spans[1] as { startTimeUnixNano: string; kind: number; status: { code: number } };
    expect(child.startTimeUnixNano).toMatch(/^\d{19}$/);
    expect(child.kind).toBe(1);
    expect(child.status.code).toBe(1);
    expect(JSON.parse(JSON.stringify(body))).toEqual(body);
  });
});

describe("audit spans: a caller's trace context (spec 175 D8)", () => {
  const TP = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01";

  it("a row whose target carries a valid traceparent continues that trace under that span", async () => {
    const { audit } = setup();
    const a = await tool(audit, "gateway.tools/call", { target: { traceparent: TP } });
    const b = await tool(audit, "gateway.tools/list", { target: { traceparent: TP } });
    const traces = projectTraces([a, b]);
    expect(traces).toHaveLength(1);
    const spans = traces[0]?.spans ?? [];
    expect(spans.map((s) => s.traceId)).toEqual([
      "0af7651916cd43dd8448eb211c80319c",
      "0af7651916cd43dd8448eb211c80319c",
    ]);
    expect(spans.map((s) => s.parentSpanId)).toEqual(["b7ad6b7169203331", "b7ad6b7169203331"]);
    expect(spans[0]?.spanId).toBe(a.hash.slice(0, 16));
  });

  it("a malformed traceparent leaves the row a trace of its own", async () => {
    const { audit } = setup();
    const row = await tool(audit, "gateway.tools/call", { target: { traceparent: "junk" } });
    const [t] = projectTraces([row]);
    expect(t?.trace.kind).toBe("row");
    expect(t?.spans[0]?.parentSpanId).toBeNull();
  });

  it("an assistant turn still wins over a traceparent", async () => {
    const { audit } = setup();
    const row = await tool(audit, "list_vms", { ...turn, target: { traceparent: TP } });
    expect(projectTraces([row])[0]?.trace.kind).toBe("turn");
  });
});
