// Spec 065 T001: expiry watch over HTTP and MCP. GET /api/expiry, GET and PUT /api/expiry/windows,
// audited; the expiry.collect job through the scheduler; the Inbox items moving as the fake clock
// moves; list_expiry over MCP for an agent key and expiry_windows_set refused for it; the tools/list
// golden; and that no credential appears in a response.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  expiryReportViewSchema,
  expiryWindowsViewSchema,
  inboxListSchema,
  scheduleRunSchema,
  scheduleSchema,
} from "@infra-plane/contracts";
import { createDemoExpiry, type FakeExpiry } from "@infra-plane/expiry-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const GOLDEN = join(
  dirname(fileURLToPath(import.meta.url)),
  "fixtures/mcp-tools-list.expiry.golden.json",
);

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

const call = (
  h: Harness,
  op: Operator,
  path: string,
  init: { method?: string; json?: unknown } = {},
) =>
  h.app.request(path, {
    method: init.method ?? "GET",
    headers: {
      cookie: `ip_session=${op.cookie}`,
      origin: ORIGIN,
      "x-csrf-token": op.csrf,
      ...(init.json !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(init.json !== undefined ? { body: JSON.stringify(init.json) } : {}),
  });

describe("expiry watch without a source", () => {
  let h: Harness;
  let op: Operator;
  beforeAll(async () => {
    h = await startHarness();
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });

  it("answers an empty, not-configured report and windows", async () => {
    const report = expiryReportViewSchema.parse(await (await call(h, op, "/api/expiry")).json());
    expect(report).toMatchObject({ configured: false, items: [], tunnels: [], readAt: null });
    const windows = expiryWindowsViewSchema.parse(
      await (await call(h, op, "/api/expiry/windows")).json(),
    );
    expect(windows).toMatchObject({ configured: false, version: null });
    expect(windows.effective.certificate).toEqual({ noticeDays: 30, soonDays: 7 });
  });

  it("refuses the write as 409 expiry.not_configured", async () => {
    const res = await call(h, op, "/api/expiry/windows", {
      method: "PUT",
      json: { expectedVersion: null, windows: {} },
    });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "expiry.not_configured",
    );
  });

  it("offers no job kind, and requires a session", async () => {
    const list = (await (await call(h, op, "/api/schedules")).json()) as {
      jobKinds: { id: string }[];
    };
    expect(list.jobKinds.map((k) => k.id)).not.toContain("expiry.collect");
    expect((await h.app.request("/api/expiry")).status).toBe(401);
    expect((await h.app.request("/api/expiry/windows")).status).toBe(401);
  });
});

describe("expiry watch with the demo source", () => {
  let h: Harness;
  let op: Operator;
  let fake: FakeExpiry;
  beforeAll(async () => {
    fake = createDemoExpiry();
    h = await startHarness({ expirySources: [fake] });
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });

  const runCollect = async () => {
    const list = (await (await call(h, op, "/api/schedules")).json()) as {
      schedules: { id: string; jobKind: string }[];
    };
    let id = list.schedules.find((s) => s.jobKind === "expiry.collect")?.id;
    if (!id) {
      const created = await call(h, op, "/api/schedules", {
        method: "POST",
        json: {
          title: "Collect expiry readings",
          jobKind: "expiry.collect",
          cadence: { kind: "every", n: 6, unit: "hours" },
        },
      });
      expect(created.status).toBe(201);
      id = scheduleSchema.parse(await created.json()).id;
    }
    const ran = await call(h, op, `/api/schedules/${encodeURIComponent(id)}/run`, {
      method: "POST",
    });
    expect(ran.status).toBe(200);
    scheduleRunSchema.parse(await ran.json());
    await h.scheduler.idle();
    const runs = (await (
      await call(h, op, `/api/schedules/${encodeURIComponent(id)}/runs?limit=1`)
    ).json()) as { runs: { state: string; summary: string }[] };
    return runs.runs[0];
  };

  it("is empty before the first reading, then the job kind collects the demo items", async () => {
    const before = expiryReportViewSchema.parse(await (await call(h, op, "/api/expiry")).json());
    expect(before).toMatchObject({ configured: true, readAt: null, items: [] });
    const kinds = (await (await call(h, op, "/api/schedules")).json()) as {
      jobKinds: { id: string; effect: string }[];
    };
    expect(kinds.jobKinds).toContainEqual(
      expect.objectContaining({ id: "expiry.collect", effect: "read" }),
    );
    const run = await runCollect();
    expect(run?.state).toBe("succeeded");
    expect(run?.summary).toContain("1 of 1 sources read, 6 items, 2 tunnels");
  });

  it("serves the report soonest first with states", async () => {
    const report = expiryReportViewSchema.parse(await (await call(h, op, "/api/expiry")).json());
    expect(report.items.map((i) => [i.subject, i.state])).toEqual([
      ["old.example.internal:443", "expired"],
      ["wiki.example.internal:443", "expiring"],
      ["docker-example-01", "expiring"],
      ["git.example.internal:443", "expiring"],
      ["www.example.internal:443", "valid"],
      ["example.internal", "valid"],
    ]);
    expect(report.tunnels.map((t) => [t.subject, t.state])).toEqual([
      ["docker-example-01", "up"],
      ["laptop-example", "down"],
    ]);
    expect(report.sources).toMatchObject([{ name: "demo", ok: true }]);
  });

  it("puts the items in the right Inbox groups", async () => {
    const inbox = inboxListSchema.parse(await (await call(h, op, "/api/inbox")).json());
    const by = (g: string) =>
      inbox.groups
        .find((x) => x.group === g)
        ?.items.filter((i) => /^(expiry|tunnel)\./.test(i.kind))
        .map((i) => i.kind)
        .sort();
    expect(by("cannot-wait")).toEqual(["expiry.expired", "tunnel.down"]);
    expect(by("this-week")).toEqual(["expiry.expiring"]);
    expect(by("when-you-can")).toEqual(["expiry.upcoming", "expiry.upcoming"]);
  });

  it("moves an item as the source's time moves, and clears it on renewal", async () => {
    fake.shift(-10 * 86_400_000);
    await runCollect();
    const report = expiryReportViewSchema.parse(await (await call(h, op, "/api/expiry")).json());
    expect(report.items.find((i) => i.subject === "git.example.internal:443")?.daysLeft).toBe(10);
    const wiki = report.items.find((i) => i.subject === "wiki.example.internal:443");
    expect(wiki?.state).toBe("expired");
    fake.setNotAfter(wiki?.id ?? "", new Date(Date.now() + 120 * 86_400_000));
    await runCollect();
    const after = expiryReportViewSchema.parse(await (await call(h, op, "/api/expiry")).json());
    expect(after.items.find((i) => i.subject === "wiki.example.internal:443")?.state).toBe("valid");
  });

  it("edits the windows with a version check, audited, and the next report uses them", async () => {
    const put = (json: unknown) => call(h, op, "/api/expiry/windows", { method: "PUT", json });
    const ok = await put({ expectedVersion: null, windows: { certificate: { noticeDays: 365 } } });
    expect(ok.status).toBe(200);
    const view = expiryWindowsViewSchema.parse(await ok.json());
    expect(view).toMatchObject({ version: 1 });
    expect(view.effective.certificate.noticeDays).toBe(365);
    expect(view.baseline.certificate.noticeDays).toBe(30);
    const report = expiryReportViewSchema.parse(await (await call(h, op, "/api/expiry")).json());
    expect(report.items.find((i) => i.subject === "www.example.internal:443")?.state).toBe(
      "expiring",
    );
    const stale = await put({ expectedVersion: null, windows: {} });
    expect(stale.status).toBe(409);
    const body = (await stale.json()) as {
      error: { code: string; details?: { current?: unknown } };
    };
    expect(body.error.code).toBe("expiry.conflict");
    expect(body.error.details?.current).toMatchObject({ version: 1 });
    const bad = await put({ expectedVersion: 1, windows: { domain: { noticeDays: 3 } } });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: { code: string } }).error.code).toBe("expiry.invalid");
    expect((await put({ expectedVersion: 1, windows: { domain: { noticeDays: 0 } } })).status).toBe(
      400,
    );
    const entries = (await h.audits()).filter((e) => e.tool.startsWith("expiry."));
    expect(entries.map((e) => [e.tool, e.outcome])).toContainEqual([
      "expiry.windows_set",
      "succeeded",
    ]);
    expect(entries.map((e) => e.tool)).toContain("expiry.report");
  });

  it("holds no credential in any response", async () => {
    for (const path of ["/api/expiry", "/api/expiry/windows"]) {
      const text = await (await call(h, op, path)).text();
      expect(text).not.toMatch(/PRIVATE KEY|BEGIN CERTIFICATE|tskey-|Bearer /);
    }
  });
});

describe("expiry watch over MCP", () => {
  let h: Harness;
  let secret: string;
  let rpcId = 0;
  const rpc = async (method: string, params: unknown) => {
    const res = await h.app.request("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
    });
    return (await res.json()) as { result?: Record<string, unknown> };
  };

  beforeAll(async () => {
    const fake = createDemoExpiry();
    h = await startHarness({ expirySources: [fake] });
    await h.expiry?.collect(new Date(Date.now() + 60_000));
    const op = await operatorOf(h);
    const res = await call(h, op, "/api/agent-keys", {
      method: "POST",
      json: { name: "expiry-golden" },
    });
    secret = ((await res.json()) as { secret: string }).secret;
  });
  afterAll(async () => {
    await h.close();
  });

  it("offers list_expiry and not expiry_windows_set; the tool list is pinned", async () => {
    const out = await rpc("tools/list", {});
    const tools = (out.result as { tools: { name: string }[] }).tools;
    expect(tools.map((t) => t.name)).toContain("list_expiry");
    expect(tools.map((t) => t.name)).not.toContain("expiry_windows_set");
    const text = `${JSON.stringify(tools, null, 2)}\n`;
    if (process.env.UPDATE_GOLDEN === "1") writeFileSync(GOLDEN, text);
    expect(JSON.parse(text)).toEqual(JSON.parse(readFileSync(GOLDEN, "utf8")));
  });

  it("list_expiry answers items soonest first and honours a filter", async () => {
    const out = await rpc("tools/call", { name: "list_expiry", arguments: { kind: "domain" } });
    const r = out.result as {
      isError?: boolean;
      structuredContent?: { items: { subject: string }[] };
    };
    expect(r.isError).not.toBe(true);
    expect(r.structuredContent?.items.map((i) => i.subject)).toEqual(["example.internal"]);
  });

  it("refuses an agent key the window write", async () => {
    const out = await rpc("tools/call", {
      name: "expiry_windows_set",
      arguments: { expectedVersion: null, windows: {} },
    });
    expect((out.result as { isError?: boolean } | undefined)?.isError ?? true).toBe(true);
  });
});
