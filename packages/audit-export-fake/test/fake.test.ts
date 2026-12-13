import type { AuditSpan } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createFakeAuditExporter } from "../src/index.js";

const span = (n: number): AuditSpan => ({
  traceId: "a".repeat(32),
  spanId: n.toString(16).padStart(16, "0"),
  parentSpanId: null,
  name: "x",
  start: new Date("2026-12-12T12:00:00.000Z"),
  end: new Date("2026-12-12T12:00:00.000Z"),
  status: { code: "unset" },
  attributes: {},
});

describe("fake audit exporter", () => {
  const deadline = new Date("2026-12-12T12:01:00.000Z");

  it("keeps accepted batches in order", async () => {
    const f = createFakeAuditExporter();
    expect(await f.export([span(1), span(2)], deadline)).toEqual({ ok: true, accepted: 2 });
    await f.export([span(3)], deadline);
    expect(f.batches).toHaveLength(2);
    expect(f.spans().map((s) => s.spanId.slice(-1))).toEqual(["1", "2", "3"]);
  });

  it("fails the next n exports on request, keeping nothing", async () => {
    const f = createFakeAuditExporter();
    f.failNext(1, "down");
    expect(await f.export([span(1)], deadline)).toEqual({
      ok: false,
      error: "down",
      retryable: true,
    });
    expect(f.spans()).toHaveLength(0);
    expect((await f.export([span(1)], deadline)).ok).toBe(true);
    expect(f.calls).toBe(2);
  });
});
