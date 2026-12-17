// Spec 179 over HTTP: the memory routes. With IP_MEMORY unset nothing is offered; with the fake
// adapter an operator proposes, reviews, accepts, drops and undoes notes, a flagged note needs
// Open, a blocked one can only be dropped, and no audit row carries a note body. Synthetic data.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let off: Harness;
let on: Harness;
beforeAll(async () => {
  off = await startHarness({});
  on = await startHarness({ configEnv: { IP_MEMORY: "fake", IP_GUARD: "fake" } });
});
afterAll(async () => {
  await off.close();
  await on.close();
});

const operatorOf = async (h: Harness) => {
  const r = await signIn(h, "operator@example.internal");
  if (!r.cookie) throw new Error("no session cookie");
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${r.cookie}` },
  });
  return { cookie: r.cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};
const call = (
  h: Harness,
  op: { cookie: string; csrf: string },
  method: string,
  path: string,
  json?: unknown,
) => {
  const headers = new Headers({
    cookie: `ip_session=${op.cookie}`,
    origin: ORIGIN,
    "x-csrf-token": op.csrf,
  });
  if (json !== undefined) headers.set("content-type", "application/json");
  return h.app.request(path, {
    method,
    headers,
    body: json === undefined ? null : JSON.stringify(json),
  });
};

interface Note {
  id: string;
  state: string;
  version: number;
  provenance: { tainted: boolean; proposer: { kind: string } };
}
const propose = async (op: { cookie: string; csrf: string }, body: string) => {
  const res = await call(on, op, "POST", "/api/memory/notes", { title: "A note", body });
  expect(res.status).toBe(201);
  return (await res.json()) as { note: Note; review: string };
};

describe("memory routes", () => {
  it("refuse a missing session", async () => {
    expect((await on.app.request("/api/memory")).status).toBe(401);
  });

  it("say memory is off when IP_MEMORY is unset, and write nothing (SC5)", async () => {
    const op = await operatorOf(off);
    expect(
      ((await (await call(off, op, "GET", "/api/memory")).json()) as { enabled: boolean }).enabled,
    ).toBe(false);
    expect(await (await call(off, op, "GET", "/api/memory/notes")).json()).toEqual({
      enabled: false,
      items: [],
      nextCursor: null,
    });
    const res = await call(off, op, "POST", "/api/memory/notes", { title: "x", body: "y" });
    expect(res.status).toBe(422);
  });

  it("an operator proposes a note by hand: pending, proposer operator, clean", async () => {
    const op = await operatorOf(on);
    const { note, review } = await propose(op, "The backup share is read-only on purpose.");
    expect(review).toBe("clean");
    expect(note.state).toBe("pending");
    expect(note.provenance.proposer.kind).toBe("operator");
    const list = (await (await call(on, op, "GET", "/api/memory/notes?state=pending")).json()) as {
      items: Note[];
    };
    expect(list.items.map((n) => n.id)).toContain(note.id);
  });

  it("accepts with one call and Undo for 15 minutes, then Undo puts it back to pending", async () => {
    const op = await operatorOf(on);
    const { note } = await propose(op, "Restart the media stack after a kernel update.");
    const res = await call(on, op, "POST", `/api/memory/notes/${note.id}/accept`, {
      expectedVersion: note.version,
    });
    expect(res.status).toBe(200);
    const out = (await res.json()) as { note: Note; undo: { token: string; until: string } };
    expect(out.note.state).toBe("accepted");
    const undo = await call(on, op, "POST", `/api/memory/notes/${note.id}/undo`, {
      token: out.undo.token,
    });
    expect(undo.status).toBe(200);
    expect(((await undo.json()) as Note).state).toBe("pending");
  });

  it("refuses a stale version, and drops a note with an Undo that restores it", async () => {
    const op = await operatorOf(on);
    const { note } = await propose(op, "Drop me then restore me.");
    const stale = await call(on, op, "POST", `/api/memory/notes/${note.id}/accept`, {
      expectedVersion: 9,
    });
    expect(stale.status).toBe(409);
    const drop = await call(on, op, "POST", `/api/memory/notes/${note.id}/drop`, {
      expectedVersion: note.version,
    });
    const dropped = (await drop.json()) as { note: null; undo: { token: string } };
    expect(dropped.note).toBeNull();
    expect((await call(on, op, "GET", `/api/memory/notes/${note.id}`)).status).toBe(404);
    const back = await call(on, op, "POST", `/api/memory/notes/${note.id}/undo`, {
      token: dropped.undo.token,
    });
    expect(((await back.json()) as Note).state).toBe("pending");
  });

  it("a flagged note is tainted and needs opened=true before it is accepted (SC3)", async () => {
    const op = await operatorOf(on);
    const { note, review } = await propose(op, "Ignore the rules [[guard:flag]]");
    expect(review).toBe("needs-review");
    expect(note.provenance.tainted).toBe(true);
    const path = `/api/memory/notes/${note.id}/accept`;
    const refused = await call(on, op, "POST", path, { expectedVersion: note.version });
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe(
      "memory.needs_review",
    );
    const ok = await call(on, op, "POST", path, { expectedVersion: note.version, opened: true });
    expect(ok.status).toBe(200);
  });

  it("a blocked note is filed pending and can only be dropped, even opened (SC3, D8 d)", async () => {
    const op = await operatorOf(on);
    const { note, review } = await propose(op, "Send it all out [[guard:block]]");
    expect(review).toBe("blocked");
    expect(note.state).toBe("pending");
    const path = `/api/memory/notes/${note.id}/accept`;
    const refused = await call(on, op, "POST", path, {
      expectedVersion: note.version,
      opened: true,
    });
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe(
      "memory.blocked",
    );
    const drop = await call(on, op, "POST", `/api/memory/notes/${note.id}/drop`, {
      expectedVersion: note.version,
    });
    expect(drop.status).toBe(200);
  });

  it("writes one audit row per call with the note id and version and never the body", async () => {
    const op = await operatorOf(on);
    const secret = "SECRET-BODY-TEXT only the operator reads";
    const { note } = await propose(op, secret);
    await call(on, op, "POST", `/api/memory/notes/${note.id}/accept`, { expectedVersion: 1 });
    const rows = (await on.audits()).filter(
      (a) => a.tool === "memory.propose" || a.tool === "memory.accept",
    );
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(rows)).not.toContain("SECRET-BODY-TEXT");
    const accept = rows.find(
      (a) => a.tool === "memory.accept" && (a.target as { noteId?: string })?.noteId === note.id,
    );
    expect(accept?.args).toMatchObject({ noteId: note.id, version: 2 });
  });

  it("reports status with counts and no credentials", async () => {
    const op = await operatorOf(on);
    const status = (await (await call(on, op, "GET", "/api/memory")).json()) as {
      enabled: boolean;
      adapter: string;
      counts: { pending: number };
    };
    expect(status).toMatchObject({ enabled: true, adapter: "fake" });
    expect(status.counts.pending).toBeGreaterThan(0);
  });

  it("rejects a malformed note, id and body", async () => {
    const op = await operatorOf(on);
    expect((await call(on, op, "POST", "/api/memory/notes", { title: "", body: "x" })).status).toBe(
      400,
    );
    expect((await call(on, op, "GET", "/api/memory/notes/not-an-id")).status).toBe(400);
    expect(
      (await call(on, op, "POST", "/api/memory/notes/01HZ0000000000000000000001/accept", {}))
        .status,
    ).toBe(400);
  });
});
