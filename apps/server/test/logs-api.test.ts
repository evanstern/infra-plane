// Spec 061 T012: the log routes over HTTP: reads audited with the registry's codes, a native
// query audited with its text, and every route 404 when no store is configured. Fake store only.
import {
  createLogService,
  createRuntimeInventoryService,
  type LogService,
  readLogWorld,
} from "@infra-plane/core";
import { createDemoLlm } from "@infra-plane/llm-fake";
import { createDemoLogs } from "@infra-plane/logs-fake";
import { createDemoRuntimes } from "@infra-plane/runtime-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

interface Operator {
  readonly cookie: string;
  readonly csrf: string;
}

const operatorOf = async (h: Harness): Promise<Operator> => {
  const r = await signIn(h, "operator@example.internal");
  const cookie = r.cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  return { cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};

const api = (h: Harness, op: Operator, method: string, path: string, body?: unknown) =>
  h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${op.cookie}`,
      origin: ORIGIN,
      "x-csrf-token": op.csrf,
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const SHOP = "stack:docker-example-01/shop";

describe("log routes with a store configured", () => {
  let h: Harness;
  let op: Operator;
  let store: ReturnType<typeof createDemoLogs>;
  let logs: LogService;
  beforeAll(async () => {
    const demo = createDemoRuntimes();
    const runtime = createRuntimeInventoryService(
      demo.map((d) => ({ port: d.runtime, vmid: d.vmid })),
      { clock: () => new Date() },
    );
    await runtime.refreshNow();
    store = createDemoLogs();
    logs = createLogService({
      store,
      world: () => readLogWorld({ runtime }),
      clock: () => new Date(),
      llm: createDemoLlm(),
    });
    h = await startHarness({ runtime, logs });
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });

  const lastAudit = async (tool: string) =>
    (await h.audits()).filter((a) => a.tool === tool).at(-1);

  it("POST /api/logs/query answers lines and audits the read", async () => {
    const res = await api(h, op, "POST", "/api/logs/query", {
      entities: [SHOP],
      terms: ["error"],
      window: "24h",
      limit: 50,
    });
    expect(res.status).toBe(200);
    const page = (await res.json()) as { lines: { text: string; entity: string | null }[] };
    expect(page.lines.length).toBeGreaterThan(0);
    expect(page.lines.every((l) => /error/i.test(l.text))).toBe(true);
    expect((await lastAudit("logs.query"))?.outcome).toBe("succeeded");
  });

  it("POST /api/logs/native audits the query text", async () => {
    const compiled = (await (
      await api(h, op, "POST", "/api/logs/query", { entities: [SHOP], window: "1h" })
    ).json()) as { native: { text: string } };
    const now = Date.now();
    const res = await api(h, op, "POST", "/api/logs/native", {
      text: compiled.native.text,
      from: new Date(now - 3_600_000).toISOString(),
      to: new Date(now).toISOString(),
      limit: 20,
    });
    expect(res.status).toBe(200);
    const audit = await lastAudit("logs.native");
    expect(audit?.outcome).toBe("succeeded");
    expect((audit?.args as { text?: string } | null)?.text).toBe(compiled.native.text);
  });

  it("POST /api/logs/count fills the window with buckets", async () => {
    const res = await api(h, op, "POST", "/api/logs/count", {
      entities: [SHOP],
      window: "24h",
      stepSec: 3600,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { buckets: { count: number }[] };
    expect(body.buckets.length).toBeGreaterThanOrEqual(24);
    expect((await lastAudit("logs.count"))?.outcome).toBe("succeeded");
  });

  it("GET /api/logs/new-since lists the demo's new pattern", async () => {
    const res = await api(h, op, "GET", "/api/logs/new-since?hours=24");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { patterns: { template: string; change: string }[] };
    expect(
      body.patterns.some((p) => p.change === "new" && p.template.includes("connection refused")),
    ).toBe(true);
    expect((await lastAudit("logs.new_since"))?.outcome).toBe("succeeded");
  });

  it("POST /api/logs/draft drafts without reading the store, audited with the question", async () => {
    const res = await api(h, op, "POST", "/api/logs/draft", {
      question: "errors from the shop stack in the last hour",
    });
    expect(res.status).toBe(200);
    const draft = (await res.json()) as { kind: string; query: { entities: string[] } };
    expect(draft.kind).toBe("logs");
    expect(draft.query.entities).toEqual([SHOP]);
    expect(JSON.stringify(await lastAudit("logs.draft"))).toContain("errors from the shop");
  });

  it("GET /api/logs/store answers the store view", async () => {
    const res = await api(h, op, "GET", "/api/logs/store");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ configured: true, kind: "fake" });
  });

  it("answers bad input with 400 and a store that cannot be reached by name, audited", async () => {
    const bad = await api(h, op, "POST", "/api/logs/query", { window: "3y" });
    expect(bad.status).toBe(400);
    const unplaced = await api(h, op, "POST", "/api/logs/query", { entities: ["vm:4242"] });
    expect(unplaced.status).toBe(400);
    expect(((await unplaced.json()) as { error: { code: string } }).error.code).toBe(
      "logs.unplaced_entity",
    );
    store.setUnreachable(true);
    try {
      const down = await api(h, op, "POST", "/api/logs/query", { window: "1h" });
      expect(down.status).toBe(503);
      expect(JSON.stringify(await down.json())).toContain("demo-logs");
      expect((await lastAudit("logs.query"))?.outcome).toBe("refused");
    } finally {
      store.setUnreachable(false);
    }
  });
});

describe("log routes without a store", () => {
  let h: Harness;
  let op: Operator;
  beforeAll(async () => {
    h = await startHarness();
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });

  it("answers 404 for every route", async () => {
    for (const [m, p, b] of [
      ["POST", "/api/logs/query", {}],
      ["POST", "/api/logs/native", {}],
      ["POST", "/api/logs/count", {}],
      ["GET", "/api/logs/new-since", undefined],
      ["POST", "/api/logs/draft", {}],
      ["GET", "/api/logs/store", undefined],
    ] as const) {
      expect((await api(h, op, m, p, b)).status, `${m} ${p}`).toBe(404);
    }
  });
});
