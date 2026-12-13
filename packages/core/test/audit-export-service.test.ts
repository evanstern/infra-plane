// Spec 123 T004: the audit export service. Settings are layered (file under app record); the push
// job keeps a cursor, holds an open trace until its settle window passes, and moves the cursor
// only when the collector accepts a batch. Every time is the injected clock, so the test is the
// same at any hour.
import type { AuditExportConfig } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createAuditExportService } from "../src/app/audit-export/service.js";
import { createAuditService } from "../src/app/audit-service.js";
import type {
  AuditExportOutcome,
  AuditSpan,
  AuditSpanExporterPort,
} from "../src/ports/audit-span-exporter.js";
import { createMiniStore } from "./support/mini-store.js";

const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;
const agent = { kind: "agent", keyId: "k1" } as const;

const fileConfig: AuditExportConfig = {
  adapter: "otlp-http",
  endpoint: "https://collector.example.internal:4318",
  headers: [{ name: "Authorization", env: "EXPORT_TOKEN", prefix: "Bearer " }],
  serviceName: "infra-plane",
  intervalSec: 60,
  settleSec: 120,
  batchRows: 500,
  backfill: false,
  enabled: true,
};

const setup = (file: AuditExportConfig | null = fileConfig, content: "off" | "args" = "off") => {
  const store = createMiniStore();
  let nowMs = Date.parse("2026-12-12T12:00:00.000Z");
  const clock = () => new Date(nowMs);
  const advance = (sec: number) => {
    nowMs += sec * 1000;
  };
  const audit = createAuditService(store, clock, { readWindowSec: 0 });
  const sent: AuditSpan[][] = [];
  const fail = { next: 0 };
  const exporter: AuditSpanExporterPort = {
    kind: "fake",
    async export(spans): Promise<AuditExportOutcome> {
      if (fail.next > 0) {
        fail.next -= 1;
        return { ok: false, error: "the collector answered 503", retryable: true };
      }
      sent.push([...spans]);
      return { ok: true, accepted: spans.length };
    },
  };
  const built: AuditExportConfig[] = [];
  const svc = createAuditExportService({
    store,
    clock,
    file,
    content,
    build: (c) => {
      built.push(c);
      return exporter;
    },
    headerSet: (h) => h.env === "EXPORT_TOKEN",
  });
  const row = (tool: string, extra: Record<string, unknown> = {}) =>
    audit.record({
      actor: operator,
      surface: "ui",
      tool,
      kind: "read",
      outcome: "succeeded",
      ...extra,
    });
  return { store, svc, audit, row, advance, sent, fail, built, clock };
};

const seqsSent = (sent: AuditSpan[][]): number[] =>
  sent
    .flat()
    .map((s) => s.attributes["infra_plane.audit.seq"] as number)
    .sort((a, b) => a - b);

describe("settings", () => {
  it("is off with no file and no record", async () => {
    const { svc } = setup(null);
    expect(svc.configured()).toBe(false);
    const v = await svc.status();
    expect(v.status).toBe("off");
    expect(v.origin).toBe("none");
    expect((await svc.tick(true)).outcome).toBe("off");
  });

  it("reads the file, and shows header references by name with set or missing, never a value", async () => {
    const { svc } = setup();
    const v = await svc.status();
    expect(v.origin).toBe("file");
    expect(v.endpoint).toBe("https://collector.example.internal:4318");
    expect(v.headers).toEqual([
      { name: "Authorization", reference: "env:EXPORT_TOKEN", set: true },
    ]);
    expect(v.semconvVersion).toBe("1.37.0");
    expect(JSON.stringify(v)).not.toContain("Bearer");
  });

  it("lays an app record over the file and drops it on reset", async () => {
    const { svc } = setup();
    const set = await svc.set(operator, { intervalSec: 300, enabled: true }, null);
    expect(set.origin).toBe("app");
    expect(set.intervalSec).toBe(300);
    expect(set.endpoint).toBe("https://collector.example.internal:4318");
    expect(set.recordVersion).toBe(1);
    const reset = await svc.reset(operator);
    expect(reset.removed).toEqual({ intervalSec: 300, enabled: true });
    expect(reset.settings.origin).toBe("file");
    expect(reset.settings.intervalSec).toBe(60);
  });

  it("lets an app record disable a file's settings", async () => {
    const { svc } = setup();
    const v = await svc.set(operator, { enabled: false }, null);
    expect(v.status).toBe("off");
    expect((await svc.tick(true)).outcome).toBe("off");
  });

  it("refuses an agent, a stale version, and a result that is incomplete", async () => {
    const { svc } = setup(null);
    await expect(svc.set(agent, { enabled: true }, null)).rejects.toMatchObject({
      code: "not-operator",
    });
    await expect(svc.set(operator, { enabled: true }, null)).rejects.toMatchObject({
      code: "audit_export.invalid",
    });
    await svc.set(operator, { endpoint: "https://c.example.internal" }, null);
    await expect(
      svc.set(operator, { endpoint: "https://c.example.internal", intervalSec: 90 }, null),
    ).rejects.toMatchObject({
      code: "audit_export.conflict",
    });
    await expect(
      svc.set(operator, { endpoint: "https://c.example.internal", intervalSec: 90 }, 1),
    ).resolves.toMatchObject({
      recordVersion: 2,
    });
    await expect(svc.reset(operator, 1)).rejects.toMatchObject({ code: "audit_export.conflict" });
  });
});

describe("the push job", () => {
  it("starts after the newest row on the first run, then exports rows written later", async () => {
    const { svc, row, advance, sent } = setup();
    await row("old_one");
    expect((await svc.tick(true)).outcome).toBe("initialised");
    expect((await svc.status()).state.cursorSeq).toBe(0);
    advance(1);
    await row("new_one");
    advance(200);
    const r = await svc.tick(true);
    expect(r).toMatchObject({ outcome: "pushed", rows: 1, batches: 1 });
    expect(seqsSent(sent)).toEqual([1]);
    expect((await svc.status()).state).toMatchObject({ cursorSeq: 1, exportedRows: 1 });
    expect((await svc.status()).status).toBe("ok");
    // Nothing new: nothing sent again.
    advance(60);
    expect((await svc.tick(true)).outcome).toBe("idle");
    expect(sent).toHaveLength(1);
  });

  it("exports the whole log when backfill is on", async () => {
    const { svc, row, advance, sent } = setup({ ...fileConfig, backfill: true });
    await row("a");
    await row("b");
    advance(300);
    expect((await svc.tick(true)).outcome).toBe("pushed");
    expect(seqsSent(sent)).toEqual([0, 1]);
  });

  it("holds an open turn inside the settle window and sends it as one trace afterwards", async () => {
    const { svc, row, advance, sent } = setup({ ...fileConfig, backfill: true });
    const turn = { via: "assistant", conversationId: "c1", turnId: "t1" } as const;
    await row("early_single");
    advance(300);
    await row("tool_a", turn);
    advance(30);
    await row("tool_b", turn);
    advance(10); // the turn's newest row is 10 s old; the window is 120 s
    const first = await svc.tick(true);
    // The single row is old enough, but it sits below the held turn, so it goes; the turn waits.
    expect(first).toMatchObject({ outcome: "pushed", rows: 1, held: 2 });
    expect(seqsSent(sent)).toEqual([0]);
    expect((await svc.status()).state.cursorSeq).toBe(0);
    advance(130);
    const second = await svc.tick(true);
    expect(second).toMatchObject({ outcome: "pushed", rows: 2 });
    const turnSpans = sent[1] ?? [];
    expect(turnSpans).toHaveLength(3);
    expect(new Set(turnSpans.map((s) => s.traceId)).size).toBe(1);
  });

  it("never skips a settled row that sits above a held trace", async () => {
    const { svc, row, advance, sent } = setup({ ...fileConfig, backfill: true });
    const turn = { via: "assistant", conversationId: "c1", turnId: "t1" } as const;
    await row("turn_first", turn); // seq 0
    advance(1);
    await row("single_between"); // seq 1, settled long before the turn ends
    advance(200);
    await row("turn_last", turn); // seq 2, the turn is still open
    advance(10);
    const first = await svc.tick(true);
    expect(first).toMatchObject({ outcome: "idle", held: 2 });
    expect(sent).toHaveLength(0);
    expect((await svc.status()).state.cursorSeq).toBe(-1);
    advance(130);
    await svc.tick(true);
    expect([...new Set(seqsSent(sent))]).toEqual([0, 1, 2]);
  });

  it("moves the cursor only when the collector accepts, and sends again after a failure", async () => {
    const { svc, row, advance, sent, fail } = setup({ ...fileConfig, backfill: true });
    await row("a");
    advance(300);
    fail.next = 1;
    expect((await svc.tick(true)).outcome).toBe("failed");
    let v = await svc.status();
    expect(v.status).toBe("error");
    expect(v.state.cursorSeq).toBe(-1);
    expect(v.state.lastError).toBe("the collector answered 503");
    expect(sent).toHaveLength(0);
    advance(60);
    expect((await svc.tick(true)).outcome).toBe("pushed");
    v = await svc.status();
    expect(v.status).toBe("ok");
    expect(v.state).toMatchObject({ cursorSeq: 0, lastError: null });
    expect(seqsSent(sent)).toEqual([0]);
  });

  it("does not run again before the interval has passed, unless forced", async () => {
    const { svc, row, advance } = setup({ ...fileConfig, backfill: true });
    await row("a");
    advance(300);
    expect((await svc.tick()).outcome).toBe("pushed");
    advance(10);
    expect((await svc.tick()).outcome).toBe("waiting");
    advance(60);
    expect((await svc.tick()).outcome).toBe("idle");
  });

  it("splits a long backlog into batches of whole traces", async () => {
    const { svc, row, advance, sent } = setup({ ...fileConfig, backfill: true, batchRows: 2 });
    for (let i = 0; i < 5; i++) await row(`r${i}`);
    advance(300);
    const r = await svc.tick(true);
    expect(r).toMatchObject({ outcome: "pushed", batches: 3, rows: 5 });
    expect(sent.map((b) => b.length)).toEqual([2, 2, 1]);
    expect((await svc.status()).state.cursorSeq).toBe(4);
  });

  it("is safe when the clock moves backwards: rows from the future are held, not lost", async () => {
    const { svc, row, advance, sent } = setup({ ...fileConfig, backfill: true });
    advance(3 * 86400);
    await row("written_in_the_future");
    advance(-3 * 86400);
    const r = await svc.tick(true);
    expect(r).toMatchObject({ outcome: "idle", held: 1 });
    expect(sent).toHaveLength(0);
    advance(3 * 86400 + 200);
    expect((await svc.tick(true)).outcome).toBe("pushed");
    expect(seqsSent(sent)).toEqual([0]);
  });

  it("leaves tool arguments out unless content export is on", async () => {
    for (const content of ["off", "args"] as const) {
      const { svc, row, advance, sent } = setup({ ...fileConfig, backfill: true }, content);
      await row("x", { args: { note: "visible-note" } });
      advance(300);
      await svc.tick(true);
      expect(JSON.stringify(sent).includes("visible-note")).toBe(content === "args");
    }
  });

  it("builds the exporter once per settings, and again when they change", async () => {
    const { svc, row, advance, built } = setup({ ...fileConfig, backfill: true });
    await row("a");
    advance(300);
    await svc.tick(true);
    await row("b");
    advance(300);
    await svc.tick(true);
    expect(built).toHaveLength(1);
    await svc.set(operator, { serviceName: "other-name" }, null);
    await row("c");
    advance(300);
    await svc.tick(true);
    expect(built).toHaveLength(2);
  });
});
