// Spec 101 (TASK-124): audit rows carry a kind, repeated successful reads are written once per
// window, and the audit query filters by kind. Runs over the UI API with the production window.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let h: Harness;
let cookie: string;
let csrf: string;

beforeAll(async () => {
  h = await startHarness({ auditReadWindowSec: 600 });
  const r = await signIn(h, "operator@example.internal");
  if (!r.cookie) throw new Error("no session cookie");
  cookie = r.cookie;
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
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

const rows = async (tool: string) => (await h.audits()).filter((a) => a.tool === tool);

describe("audit kind and read window over the UI API", () => {
  it("writes a polled GET once per window and each POST as a change", async () => {
    for (let i = 0; i < 20; i++) {
      expect((await api("GET", "/api/plans")).status).toBe(200);
      h.advance(2000);
    }
    const lists = await rows("list_plans");
    expect(lists).toHaveLength(1);
    expect(lists[0]).toMatchObject({ kind: "read", surface: "ui", outcome: "succeeded" });

    for (let i = 0; i < 2; i++) {
      await api("POST", "/api/agent-keys", { name: `kind-test-${i}` });
    }
    const keys = (await h.audits()).filter((a) => a.kind === "change" && a.surface === "ui");
    expect(keys.length).toBeGreaterThanOrEqual(2);

    // Past the window the same read is written again.
    h.advance(600_000);
    await api("GET", "/api/plans");
    expect(await rows("list_plans")).toHaveLength(2);
    expect(await h.verifyAudit()).toEqual({ intact: true });
  });

  it("filters the audit query by kind and refuses an unknown kind", async () => {
    const get = async (q: string) => {
      const res = await api("GET", `/api/audit${q}`);
      return {
        status: res.status,
        body: (await res.json()) as { entries: { kind?: string; tool: string }[] },
      };
    };
    const changes = await get("?kind=change");
    expect(changes.status).toBe(200);
    expect(changes.body.entries.length).toBeGreaterThan(0);
    expect(changes.body.entries.every((e) => e.kind === "change")).toBe(true);
    const reads = await get("?kind=read");
    expect(reads.body.entries.length).toBeGreaterThan(0);
    expect(reads.body.entries.every((e) => e.kind === "read")).toBe(true);
    expect((await get("?kind=bogus")).status).toBe(400);
  });
});
