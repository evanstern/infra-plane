// Spec 043 phase 3 (T014, T016): GET /api/timeline and the list_timeline tool over the real app,
// the in-memory store and the fake hypervisor. Placeholders only.
import type { TimelinePage } from "@infra-plane/contracts";
import type { AuditEntry } from "@infra-plane/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let h: Harness;
let cookie: string;
let csrf: string;
let secret: string;

beforeAll(async () => {
  h = await startHarness();
  const r = await signIn(h, "operator@example.internal");
  if (!r.cookie) throw new Error("no session cookie");
  cookie = r.cookie;
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
  const made = await api("POST", "/api/agent-keys", { name: "timeline-test" });
  secret = ((await made.json()) as { secret: string }).secret;
});
afterAll(async () => {
  await h.close();
});

const api = (method: string, path: string, body?: unknown) =>
  h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${cookie}`,
      origin: ORIGIN,
      "x-csrf-token": csrf,
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

interface ErrBody {
  error: { code: string; message: string };
}

let rpcId = 0;
const mcp = async (name: string, args: unknown) => {
  const res = await h.app.request("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${secret}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: ++rpcId,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  const out = (await res.json()) as {
    result?: {
      isError?: boolean;
      structuredContent?: Record<string, unknown>;
      content: { text?: string }[];
    };
  };
  return {
    isError: out.result?.isError === true,
    data: (out.result?.structuredContent ?? {}) as unknown,
    text: out.result?.content?.[0]?.text ?? "",
  };
};

const lastAudit = async (tool: string): Promise<AuditEntry | undefined> =>
  (await h.audits()).filter((a) => a.tool === tool).at(-1);

const planOn = async (vmid: number) => {
  const res = await api("POST", "/api/plans", { action: "vm.reboot", vmid });
  expect(res.status).toBe(201);
};

describe("GET /api/timeline", () => {
  it("answers 200 with a page, newest first, including a proposed plan and agent key", async () => {
    await planOn(9001);
    const res = await api("GET", "/api/timeline");
    expect(res.status).toBe(200);
    const page = (await res.json()) as TimelinePage;
    expect(Array.isArray(page.events)).toBe(true);
    expect(page.nextCursor === null || typeof page.nextCursor === "string").toBe(true);
    expect(Array.isArray(page.unreachable)).toBe(true);
    const kinds = page.events.map((e) => e.kind);
    expect(kinds).toContain("plan.proposed");
    expect(kinds).toContain("agent-key.created");
    const times = page.events.map((e) => e.at);
    expect(times).toEqual([...times].sort().reverse());
  });

  it("filters by entity and kind, repeated or comma-separated", async () => {
    const byEntity = (await (
      await api("GET", "/api/timeline?entity=vm:9001")
    ).json()) as TimelinePage;
    expect(byEntity.events.length).toBeGreaterThan(0);
    for (const e of byEntity.events) expect(e.entity).toBe("vm:9001");

    const repeated = (await (
      await api("GET", "/api/timeline?kind=agent-key.created&kind=plan.proposed")
    ).json()) as TimelinePage;
    const comma = (await (
      await api("GET", "/api/timeline?kind=agent-key.created,plan.proposed")
    ).json()) as TimelinePage;
    expect(repeated.events.length).toBeGreaterThan(0);
    expect(comma.events.map((e) => e.id)).toEqual(repeated.events.map((e) => e.id));
    for (const e of repeated.events)
      expect(["agent-key.created", "plan.proposed"]).toContain(e.kind);

    const one = (await (
      await api("GET", "/api/timeline?kind=agent-key.created")
    ).json()) as TimelinePage;
    for (const e of one.events) expect(e.kind).toBe("agent-key.created");
  });

  it("pages with limit and cursor without repeats", async () => {
    const first = (await (await api("GET", "/api/timeline?limit=1")).json()) as TimelinePage;
    expect(first.events).toHaveLength(1);
    expect(first.nextCursor).not.toBeNull();
    const second = (await (
      await api("GET", `/api/timeline?limit=1&cursor=${encodeURIComponent(first.nextCursor ?? "")}`)
    ).json()) as TimelinePage;
    expect(second.events[0]?.id).not.toBe(first.events[0]?.id);
  });

  it.each([
    ["kind", "/api/timeline?kind=nope"],
    ["from", "/api/timeline?from=yesterday"],
    ["entity", "/api/timeline?entity=bogus"],
    ["limit", "/api/timeline?limit=0"],
    ["from and to", "/api/timeline?from=2026-02-01T00:00:00Z&to=2026-01-01T00:00:00Z"],
  ])(
    "answers 400 timeline.invalid_filter for a bad %s and audits the refusal",
    async (_n, path) => {
      const res = await api("GET", path);
      expect(res.status).toBe(400);
      expect(((await res.json()) as ErrBody).error.code).toBe("timeline.invalid_filter");
      expect(await lastAudit("timeline.list")).toMatchObject({ surface: "ui", outcome: "refused" });
    },
  );

  it("answers 400 timeline.invalid_cursor for a cursor that does not decode", async () => {
    const res = await api("GET", "/api/timeline?cursor=garbage");
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrBody).error.code).toBe("timeline.invalid_cursor");
  });

  it("answers 401 when signed out", async () => {
    const res = await h.app.request("/api/timeline");
    expect(res.status).toBe(401);
  });

  it("audits each read as timeline.list on the ui surface", async () => {
    await api("GET", "/api/timeline?entity=vm:9001");
    expect(await lastAudit("timeline.list")).toMatchObject({
      surface: "ui",
      outcome: "succeeded",
      args: { entity: "vm:9001" },
    });
  });
});

describe("list_timeline tool", () => {
  it("returns the same events as the API for the same filters, audited on mcp", async () => {
    const viaApi = (await (
      await api("GET", "/api/timeline?kind=plan.proposed,agent-key.created&limit=10")
    ).json()) as TimelinePage;
    const tool = await mcp("list_timeline", {
      kinds: ["plan.proposed", "agent-key.created"],
      limit: 10,
    });
    expect(tool.isError).toBe(false);
    const page = tool.data as TimelinePage;
    expect(page.events.map((e) => e.id)).toEqual(viaApi.events.map((e) => e.id));
    expect(JSON.parse(tool.text)).toEqual(page);
    expect(await lastAudit("list_timeline")).toMatchObject({
      surface: "mcp",
      outcome: "succeeded",
    });
  });

  it("refuses a bad kind with the registry code and audits the refusal", async () => {
    const tool = await mcp("list_timeline", { kinds: ["nope"] });
    expect(tool.isError).toBe(true);
    expect(tool.text).toContain("timeline.invalid_filter");
    expect((tool.data as ErrBody).error.code).toBe("timeline.invalid_filter");
    expect(await lastAudit("list_timeline")).toMatchObject({ surface: "mcp", outcome: "refused" });
  });

  it("refuses a bad cursor", async () => {
    const tool = await mcp("list_timeline", { cursor: "garbage" });
    expect(tool.isError).toBe(true);
    expect((tool.data as ErrBody).error.code).toBe("timeline.invalid_cursor");
  });
});
