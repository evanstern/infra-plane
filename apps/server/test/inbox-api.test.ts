// TASK-98 T008, spec 034 over HTTP: the Inbox routes, CSRF, schemas, and exactly one audit entry
// for each snooze, dismiss and undo.
import { inboxItemResponseSchema, inboxListSchema, inboxQuietSchema } from "@infra-plane/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  await h.close();
});

interface Operator {
  readonly cookie: string;
  readonly csrf: string;
}

const signInOperator = async (): Promise<Operator> => {
  const r = await signIn(h, "operator@example.internal");
  if (!r.cookie) throw new Error("no session cookie");
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${r.cookie}` },
  });
  return { cookie: r.cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};

const call = (
  op: Operator,
  path: string,
  init: RequestInit & { json?: unknown; csrf?: boolean } = {},
) => {
  const headers = new Headers(init.headers);
  headers.set("cookie", `ip_session=${op.cookie}`);
  headers.set("origin", ORIGIN);
  if (init.csrf !== false) headers.set("x-csrf-token", op.csrf);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set("content-type", "application/json");
    body = JSON.stringify(init.json);
  }
  return h.app.request(path, { ...init, headers, body: body ?? null });
};

const enc = encodeURIComponent;
const FAILED = "backup.verification-failed:vm:9002";
const NO_BACKUP = "backup.no-backup:vm:9004";

/** Audit entries a call wrote, by tool. */
const auditedBy = async (run: () => Promise<unknown>, tool: string) => {
  const before = (await h.audits()).length;
  await run();
  return (await h.audits()).slice(before).filter((e) => e.tool === tool);
};

describe("GET /api/inbox", () => {
  it("requires a session", async () => {
    expect((await h.app.request("/api/inbox")).status).toBe(401);
  });

  it("serves the ranked list in the contract shape, and audits inbox.list", async () => {
    const op = await signInOperator();
    const entries = await auditedBy(async () => {
      const res = await call(op, "/api/inbox");
      expect(res.status).toBe(200);
      const body = inboxListSchema.parse(await res.json());
      expect(body.groups.map((g) => g.group)).toEqual(["cannot-wait", "this-week", "when-you-can"]);
      const all = body.groups.flatMap((g) => g.items);
      expect(all.map((i) => i.id)).toEqual(expect.arrayContaining([FAILED, NO_BACKUP]));
      const failed = all.find((i) => i.id === FAILED);
      expect(failed?.group).toBe("cannot-wait");
      expect(failed?.action.href).toBe("/estate/vms/9002/backups");
      expect(body.counts.total).toBe(all.length);
    }, "inbox.list");
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ surface: "ui", outcome: "succeeded" });
  });
});

describe("GET /api/inbox/quiet and /api/inbox/:item", () => {
  it("serves the Quiet panel", async () => {
    const op = await signInOperator();
    const res = await call(op, "/api/inbox/quiet");
    expect(res.status).toBe(200);
    const q = inboxQuietSchema.parse(await res.json());
    expect(q.sources.map((s) => s.name)).toContain("hypervisor");
    expect(q.sources.map((s) => s.label)).toEqual([
      "Demo hypervisor: VMs",
      "Demo hypervisor: backups",
    ]);
    expect(q.reporting.total).toBe(q.sources.length);
  });

  it("serves one item for an URL-encoded id, and refuses an unknown one", async () => {
    const op = await signInOperator();
    const res = await call(op, `/api/inbox/${enc(FAILED)}`);
    expect(res.status).toBe(200);
    const body = inboxItemResponseSchema.parse(await res.json());
    expect(body.item.id).toBe(FAILED);
    expect(body.item.evidence.length).toBeGreaterThan(0);
    const missing = await call(op, `/api/inbox/${enc("backup.no-backup:vm:1")}`);
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as { error: { code: string } }).error.code).toBe("not-found");
  });
});

describe("snooze, dismiss and undo", () => {
  const until = () => new Date(Date.now() + 3_600_000).toISOString();

  it("a POST without the CSRF token is refused", async () => {
    const op = await signInOperator();
    const res = await call(op, `/api/inbox/${enc(FAILED)}/dismiss`, {
      method: "POST",
      json: { reason: "r" },
      csrf: false,
    });
    expect(res.status).toBe(403);
  });

  it("snooze hides the item, with one audit entry carrying the operator, item and reason", async () => {
    const op = await signInOperator();
    const entries = await auditedBy(async () => {
      const res = await call(op, `/api/inbox/${enc(NO_BACKUP)}/snooze`, {
        method: "POST",
        json: { reason: "waiting for the maintenance window", until: until() },
      });
      expect(res.status).toBe(200);
      const body = inboxItemResponseSchema.parse(await res.json());
      expect(body.disposition).toMatchObject({
        kind: "snooze",
        reason: "waiting for the maintenance window",
      });
    }, "inbox.snooze");
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      outcome: "succeeded",
      surface: "ui",
      actor: { kind: "operator" },
      target: { itemId: NO_BACKUP },
      args: { itemId: NO_BACKUP, reason: "waiting for the maintenance window" },
    });
    const list = inboxListSchema.parse(await (await call(op, "/api/inbox")).json());
    expect(list.groups.flatMap((g) => g.items).map((i) => i.id)).not.toContain(NO_BACKUP);
    expect(list.hidden.snoozed.map((x) => x.item.id)).toContain(NO_BACKUP);
  });

  it("undo returns the snoozed item with one audit entry", async () => {
    const op = await signInOperator();
    const entries = await auditedBy(async () => {
      const res = await call(op, `/api/inbox/${enc(NO_BACKUP)}/undo`, { method: "POST" });
      expect(res.status).toBe(200);
      expect(inboxItemResponseSchema.parse(await res.json()).disposition).toBeNull();
    }, "inbox.undo");
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ outcome: "succeeded", target: { itemId: NO_BACKUP } });
    const list = inboxListSchema.parse(await (await call(op, "/api/inbox")).json());
    expect(list.groups.flatMap((g) => g.items).map((i) => i.id)).toContain(NO_BACKUP);
  });

  it("dismiss hides the item until its facts change, and lists it as dismissed", async () => {
    const op = await signInOperator();
    const entries = await auditedBy(async () => {
      const res = await call(op, `/api/inbox/${enc(FAILED)}/dismiss`, {
        method: "POST",
        json: { reason: "known; the volume is being replaced" },
      });
      expect(res.status).toBe(200);
    }, "inbox.dismiss");
    expect(entries).toHaveLength(1);
    const list = inboxListSchema.parse(await (await call(op, "/api/inbox")).json());
    expect(list.hidden.dismissed.map((x) => x.item.id)).toContain(FAILED);
    expect(list.hidden.dismissedThisWeek).toBeGreaterThanOrEqual(1);
    await call(op, `/api/inbox/${enc(FAILED)}/undo`, { method: "POST" });
  });

  it("refuses bad input with 400 bad-input and one refused audit entry", async () => {
    const op = await signInOperator();
    const cases: { path: string; json: unknown }[] = [
      { path: `/api/inbox/${enc(FAILED)}/dismiss`, json: { reason: "" } },
      { path: `/api/inbox/${enc(FAILED)}/snooze`, json: { reason: "r" } },
      {
        path: `/api/inbox/${enc(FAILED)}/snooze`,
        json: { reason: "r", until: new Date(Date.now() - 60_000).toISOString() },
      },
      {
        path: `/api/inbox/${enc(FAILED)}/snooze`,
        json: { reason: "r", until: new Date(Date.now() + 91 * 86_400_000).toISOString() },
      },
    ];
    for (const c of cases) {
      const tool = c.path.endsWith("/dismiss") ? "inbox.dismiss" : "inbox.snooze";
      const entries = await auditedBy(async () => {
        const res = await call(op, c.path, { method: "POST", json: c.json });
        expect(res.status).toBe(400);
        expect(((await res.json()) as { error: { code: string } }).error.code).toBe("bad-input");
      }, tool);
      expect(entries).toHaveLength(1);
      expect(entries[0]?.outcome).toBe("refused");
    }
  });

  it("refuses undo of an item that is not snoozed or dismissed, and writes to an unknown item", async () => {
    const op = await signInOperator();
    const undo = await call(op, `/api/inbox/${enc(FAILED)}/undo`, { method: "POST" });
    expect(undo.status).toBe(400);
    const missing = await call(op, `/api/inbox/${enc("backup.no-backup:vm:1")}/dismiss`, {
      method: "POST",
      json: { reason: "r" },
    });
    expect(missing.status).toBe(404);
  });
});
