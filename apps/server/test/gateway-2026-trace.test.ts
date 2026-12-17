// Spec 175 T008: the gateway reads the caller's trace context (`_meta` first, the HTTP header as the
// fallback), records it on its audit row so the exported spans continue the trace (ADR-0111), and
// hands it to a 2026-07-28 upstream in `_meta`.
import { MCP_META } from "@infra-plane/contracts";
import { projectAuditSpans } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { modernRpc, rpc, setup2026 } from "./gateway-2026-support.js";

const TP = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01";
const TP_HEADER = "00-11111111111111111111111111111111-2222222222222222-00";

describe("T008: trace context in and out", () => {
  it("takes traceparent and tracestate from _meta, records them and passes them upstream", async () => {
    const t = await setup2026();
    await t.call(
      modernRpc(
        1,
        "tools/call",
        { name: "echo", arguments: {} },
        { traceparent: TP, tracestate: "vendor=a" },
      ),
    );
    const sent = t.stub.received.at(-1)?.message.params as { _meta: Record<string, unknown> };
    expect(sent._meta[MCP_META.traceparent]).toBe(TP);
    expect(sent._meta[MCP_META.tracestate]).toBe("vendor=a");
    const e = (await t.entries()).at(-1);
    expect(e?.target).toMatchObject({ traceparent: TP, tracestate: "vendor=a" });
  });

  it("falls back to the HTTP header, and _meta wins when both are there", async () => {
    const t = await setup2026();
    await t.call(modernRpc(1, "tools/list"), {
      headers: { traceparent: TP_HEADER, tracestate: "h=1" },
    });
    let sent = t.stub.received.at(-1)?.message.params as { _meta: Record<string, unknown> };
    expect(sent._meta[MCP_META.traceparent]).toBe(TP_HEADER);
    expect(sent._meta[MCP_META.tracestate]).toBe("h=1");
    await t.call(modernRpc(2, "tools/list", {}, { traceparent: TP }), {
      headers: { traceparent: TP_HEADER },
    });
    sent = t.stub.received.at(-1)?.message.params as { _meta: Record<string, unknown> };
    expect(sent._meta[MCP_META.traceparent]).toBe(TP);
  });

  it("ignores a malformed traceparent", async () => {
    const t = await setup2026();
    await t.call(modernRpc(1, "tools/list", {}, { traceparent: "not-a-trace" }));
    const sent = t.stub.received.at(-1)?.message.params as { _meta: Record<string, unknown> };
    expect(sent._meta[MCP_META.tracestate]).toBeUndefined();
    expect((await t.entries()).at(-1)?.target).not.toHaveProperty("traceparent");
  });

  it("does not add trace context to a message sent to a 2025 upstream", async () => {
    const t = await setup2026();
    t.stub.era = "2025";
    await t.call(rpc(1, "tools/list"), { headers: { traceparent: TP } });
    const sent = t.stub.received.at(-1)?.message;
    expect(JSON.stringify(sent)).not.toContain("traceparent");
    // It is still recorded: the audit row joins the caller's trace either way.
    expect((await t.entries()).at(-1)?.target).toMatchObject({ traceparent: TP });
  });

  it("the exported span continues the caller's trace under the caller's span", async () => {
    const t = await setup2026();
    await t.call(modernRpc(1, "tools/call", { name: "echo", arguments: {} }, { traceparent: TP }));
    await t.call(modernRpc(2, "tools/list", {}, { traceparent: TP }));
    const spans = projectAuditSpans(await t.entries());
    expect(spans).toHaveLength(2);
    for (const s of spans) {
      expect(s.traceId).toBe("0af7651916cd43dd8448eb211c80319c");
      expect(s.parentSpanId).toBe("b7ad6b7169203331");
    }
    expect(new Set(spans.map((s) => s.spanId)).size).toBe(2);
  });
});
