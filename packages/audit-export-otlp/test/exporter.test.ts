// Spec 123 T003: the OTLP/HTTP exporter. The collector is a stub fetch; time is injected, so the
// backoff and the deadline do not depend on the hour or on real waiting.
import { type AuditSpan, toOtlpJson } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createOtlpHttpExporter, tracesUrl } from "../src/index.js";

const span: AuditSpan = {
  traceId: "a".repeat(32),
  spanId: "b".repeat(16),
  parentSpanId: null,
  name: "invoke_agent infra-plane",
  start: new Date("2026-12-12T12:00:00.000Z"),
  end: new Date("2026-12-12T12:00:01.000Z"),
  status: { code: "ok" },
  attributes: { "infra_plane.audit.seq": 3, "infra_plane.audit.hash": "c".repeat(64) },
};

const NOW = new Date("2026-12-12T12:00:00.000Z");
const later = new Date(NOW.getTime() + 60_000);

interface Call {
  url: string;
  headers: Record<string, string>;
  body: string;
}

const stub = (statuses: (number | "network")[]) => {
  const calls: Call[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(url),
      headers: init?.headers as Record<string, string>,
      body: String(init?.body),
    });
    const next = statuses[Math.min(calls.length - 1, statuses.length - 1)];
    if (next === "network") throw new Error("ECONNREFUSED collector.example.internal");
    return new Response("{}", { status: next as number });
  }) as typeof fetch;
  return { f, calls };
};

const make = (
  statuses: (number | "network")[],
  extra: Partial<Parameters<typeof createOtlpHttpExporter>[0]> = {},
) => {
  const s = stub(statuses);
  const sleeps: number[] = [];
  const exporter = createOtlpHttpExporter({
    endpoint: "https://collector.example.internal:4318",
    fetch: s.f,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    now: () => NOW,
    ...extra,
  });
  return { exporter, calls: s.calls, sleeps };
};

describe("tracesUrl", () => {
  it("appends /v1/traces once", () => {
    expect(tracesUrl("https://c.example.internal:4318")).toBe(
      "https://c.example.internal:4318/v1/traces",
    );
    expect(tracesUrl("https://c.example.internal/otlp/")).toBe(
      "https://c.example.internal/otlp/v1/traces",
    );
    expect(tracesUrl("https://c.example.internal/v1/traces")).toBe(
      "https://c.example.internal/v1/traces",
    );
  });
});

describe("otlp-http exporter", () => {
  it("posts the OTLP JSON body to /v1/traces", async () => {
    const { exporter, calls } = make([200]);
    const out = await exporter.export([span], later);
    expect(out).toEqual({ ok: true, accepted: 1 });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://collector.example.internal:4318/v1/traces");
    expect(calls[0]?.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(calls[0]?.body ?? "")).toEqual(
      JSON.parse(JSON.stringify(toOtlpJson([span]))),
    );
  });

  it("sends headers resolved from their references at send time, and never reports a value", async () => {
    let token = "token-one";
    const { exporter, calls } = make([200, 200], {
      headers: [
        { name: "Authorization", reference: "env:EXPORT_TOKEN", resolve: () => `Bearer ${token}` },
      ],
    });
    await exporter.export([span], later);
    token = "token-two";
    await exporter.export([span], later);
    expect(calls.map((c) => c.headers.Authorization)).toEqual([
      "Bearer token-one",
      "Bearer token-two",
    ]);
  });

  it("fails without sending when a secret reference is not available, naming the reference only", async () => {
    const { exporter, calls } = make([200], {
      headers: [{ name: "Authorization", reference: "env:EXPORT_TOKEN", resolve: () => null }],
    });
    const out = await exporter.export([span], later);
    expect(calls).toHaveLength(0);
    expect(out).toMatchObject({ ok: false, retryable: false });
    expect(JSON.stringify(out)).toContain("env:EXPORT_TOKEN");
  });

  it("retries a 503 with doubling backoff and then succeeds", async () => {
    const { exporter, calls, sleeps } = make([503, 503, 200]);
    const out = await exporter.export([span], later);
    expect(out).toEqual({ ok: true, accepted: 1 });
    expect(calls).toHaveLength(3);
    expect(sleeps).toEqual([500, 1000]);
  });

  it("retries a network error, then reports a retryable failure without the host", async () => {
    const { exporter, calls } = make(["network"]);
    const out = await exporter.export([span], later);
    expect(calls).toHaveLength(3);
    expect(out).toMatchObject({ ok: false, retryable: true });
    expect(JSON.stringify(out)).not.toContain("collector.example.internal");
  });

  it("does not retry a 400 or 401", async () => {
    for (const status of [400, 401]) {
      const { exporter, calls } = make([status]);
      const out = await exporter.export([span], later);
      expect(calls).toHaveLength(1);
      expect(out).toMatchObject({ ok: false, retryable: false });
    }
  });

  it("gives up when the deadline has passed", async () => {
    const { exporter, calls } = make([200]);
    const out = await exporter.export([span], new Date(NOW.getTime() - 1));
    expect(calls).toHaveLength(0);
    expect(out).toMatchObject({ ok: false, retryable: true });
  });
});
