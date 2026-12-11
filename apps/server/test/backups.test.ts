// Spec 030, US1 and US3 over HTTP: GET /api/backups, the SSE stream, the subject detail and the
// restore-proof route, with audit entries.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  h.hypervisor.setBackupsUnreachable(false);
  await h.close();
});

interface Operator {
  readonly cookie: string;
  readonly csrf: string;
}
interface Subject {
  subject: { key: string; origin: string };
  flags: string[];
  stale: boolean;
  newest: { id: string; sourceName: string; outcome: string } | null;
}
interface StateBody {
  sources: { name: string; reachable: boolean }[];
  subjects: Subject[];
  readAt: string | null;
}
interface Detail {
  subject: { key: string };
  state: Subject;
  recent: { id: string; sourceName: string; outcome: string }[];
  proofs: { id: string; outcome: string; author: { actor: string } }[];
}

const signInOperator = async (): Promise<Operator> => {
  const r = await signIn(h, "operator@example.internal");
  if (!r.cookie) throw new Error("no session cookie");
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${r.cookie}` },
  });
  return { cookie: r.cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};

const call = (op: Operator, path: string, init: RequestInit & { json?: unknown } = {}) => {
  const headers = new Headers(init.headers);
  headers.set("cookie", `ip_session=${op.cookie}`);
  headers.set("origin", ORIGIN);
  headers.set("x-csrf-token", op.csrf);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set("content-type", "application/json");
    body = JSON.stringify(init.json);
  }
  return h.app.request(path, { ...init, headers, body: body ?? null });
};

const lastAudit = async () => (await h.audits()).at(-1);

describe("GET /api/backups", () => {
  it("requires a session", async () => {
    expect((await h.app.request("/api/backups")).status).toBe(401);
  });

  it("returns subjects with flags and the source status, and audits backups.list", async () => {
    const op = await signInOperator();
    const res = await call(op, "/api/backups");
    expect(res.status).toBe(200);
    const body = (await res.json()) as StateBody;
    expect(body.sources).toEqual([
      expect.objectContaining({ name: "hypervisor", reachable: true }),
    ]);
    const keys = body.subjects.map((s) => s.subject.key);
    expect(keys).toEqual(
      expect.arrayContaining(["vm:9001", "vm:9002", "vm:9003", "vm:9004", "vm:9999"]),
    );
    expect(body.subjects.find((s) => s.subject.key === "vm:9999")?.subject.origin).toBe("orphaned");
    expect(body.subjects.find((s) => s.subject.key === "vm:9004")?.flags).toContain("no-backup");
    expect(body.subjects.find((s) => s.subject.key === "vm:9002")?.flags).toContain(
      "verification-failed",
    );
    // Flagged subjects come first.
    const firstUnflagged = body.subjects.findIndex((s) => s.flags.length === 0);
    if (firstUnflagged >= 0) {
      expect(body.subjects.slice(firstUnflagged).every((s) => s.flags.length === 0)).toBe(true);
    }
    expect(await lastAudit()).toMatchObject({
      tool: "backups.list",
      surface: "ui",
      outcome: "succeeded",
      actor: { kind: "operator" },
    });
  });
});

describe("GET /api/backups/capabilities", () => {
  it("reports whether the hypervisor can start a backup, and audits backups.capabilities", async () => {
    expect((await h.app.request("/api/backups/capabilities")).status).toBe(401);
    const op = await signInOperator();
    const res = await call(op, "/api/backups/capabilities");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ backupsCreate: true });
    expect(await lastAudit()).toMatchObject({ tool: "backups.capabilities", outcome: "succeeded" });
  });
});

describe("GET /api/backups/subjects/:key", () => {
  it("returns the detail for a URL-encoded key and audits backups.subject", async () => {
    const op = await signInOperator();
    const res = await call(op, "/api/backups/subjects/vm%3A9002");
    expect(res.status).toBe(200);
    const d = (await res.json()) as Detail;
    expect(d.subject.key).toBe("vm:9002");
    expect(d.recent.length).toBeGreaterThan(0);
    expect(d.proofs).toEqual([]);
    expect(await lastAudit()).toMatchObject({
      tool: "backups.subject",
      outcome: "succeeded",
      target: { key: "vm:9002" },
    });
  });

  it("answers bad-input for a malformed key and not-found for an unknown subject, both audited", async () => {
    const op = await signInOperator();
    const bad = await call(op, "/api/backups/subjects/nonsense");
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: { code: string } }).error.code).toBe("bad-input");
    expect(await lastAudit()).toMatchObject({ tool: "backups.subject", outcome: "refused" });
    const missing = await call(op, "/api/backups/subjects/vm%3A424242");
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as { error: { code: string } }).error.code).toBe("not-found");
    expect(await lastAudit()).toMatchObject({ tool: "backups.subject", outcome: "refused" });
  });
});

describe("GET /api/backups/events", () => {
  it("sends a snapshot, then a change when the source state changes, and audits once", async () => {
    const op = await signInOperator();
    const abort = new AbortController();
    const res = await call(op, "/api/backups/events", { signal: abort.signal });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const nextEvent = async (): Promise<{ event: string; data: StateBody }> => {
      for (;;) {
        const end = buffer.indexOf("\n\n");
        if (end >= 0) {
          const raw = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const event = /^event: (.*)$/m.exec(raw)?.[1];
          const data = /^data: (.*)$/m.exec(raw)?.[1];
          if (event && data) return { event, data: JSON.parse(data) as StateBody };
          continue;
        }
        const chunk = await reader.read();
        if (chunk.done) throw new Error("stream ended");
        buffer += decoder.decode(chunk.value, { stream: true });
      }
    };
    const first = await nextEvent();
    expect(first.event).toBe("snapshot");
    expect(first.data.sources[0]?.reachable).toBe(true);

    h.hypervisor.setBackupsUnreachable(true);
    await h.backups.refreshNow();
    const change = await nextEvent();
    expect(change.event).toBe("change");
    expect(change.data.sources[0]?.reachable).toBe(false);
    h.hypervisor.setBackupsUnreachable(false);
    await h.backups.refreshNow();

    abort.abort();
    await reader.cancel().catch(() => {});
    expect((await h.audits()).filter((e) => e.tool === "backups.watch")).toHaveLength(1);
  });
});

describe("POST /api/backups/subjects/:key/proofs", () => {
  const proofBody = (backupId: string, over: Record<string, unknown> = {}) => ({
    backupSourceName: "hypervisor",
    backupId,
    performedAt: new Date(Date.now() - 60_000).toISOString(),
    restoredTo: "scratch-vm",
    checks: "login works, row counts match",
    outcome: "passed",
    evidence: "ticket-1",
    ...over,
  });

  it("records a proof for an operator, audits it, and shows it on the subject", async () => {
    const op = await signInOperator();
    const detail = (await (await call(op, "/api/backups/subjects/vm%3A9001")).json()) as Detail;
    const ok = detail.recent.find((b) => b.outcome === "ok");
    if (!ok) throw new Error("no successful backup seeded");
    const res = await call(op, "/api/backups/subjects/vm%3A9001/proofs", {
      method: "POST",
      json: proofBody(ok.id),
    });
    expect(res.status).toBe(201);
    const proof = (await res.json()) as { id: string; outcome: string; author: { kind: string } };
    expect(proof.outcome).toBe("passed");
    expect(proof.author.kind).toBe("operator");
    expect(await lastAudit()).toMatchObject({
      tool: "backups.record_proof",
      outcome: "succeeded",
      surface: "ui",
      target: { key: "vm:9001" },
    });
    const after = (await (await call(op, "/api/backups/subjects/vm%3A9001")).json()) as Detail;
    expect(after.proofs.map((p) => p.id)).toContain(proof.id);
  });

  it("refuses an unknown backup with bad-input and audits the refusal", async () => {
    const op = await signInOperator();
    const res = await call(op, "/api/backups/subjects/vm%3A9001/proofs", {
      method: "POST",
      json: proofBody("storage:backup/does-not-exist"),
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("bad-input");
    expect(await lastAudit()).toMatchObject({ tool: "backups.record_proof", outcome: "refused" });
  });

  it("refuses a body that does not match the schema", async () => {
    const op = await signInOperator();
    const res = await call(op, "/api/backups/subjects/vm%3A9001/proofs", {
      method: "POST",
      json: { backupSourceName: "hypervisor" },
    });
    expect(res.status).toBe(400);
    expect(await lastAudit()).toMatchObject({ tool: "backups.record_proof", outcome: "refused" });
  });

  it("refuses a non-operator with not-operator (403) and audits the refusal", async () => {
    const op = await signInOperator();
    h.setBackupsNotOperator(true);
    try {
      const res = await call(op, "/api/backups/subjects/vm%3A9001/proofs", {
        method: "POST",
        json: proofBody("any"),
      });
      expect(res.status).toBe(403);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("not-operator");
      expect(await lastAudit()).toMatchObject({
        tool: "backups.record_proof",
        outcome: "refused",
        reason: expect.stringContaining("operator"),
      });
    } finally {
      h.setBackupsNotOperator(false);
    }
  });

  it("answers unreachable when the source cannot be read", async () => {
    const op = await signInOperator();
    const detail = (await (await call(op, "/api/backups/subjects/vm%3A9001")).json()) as Detail;
    const ok = detail.recent.find((b) => b.outcome === "ok");
    h.hypervisor.setBackupsUnreachable(true);
    try {
      const res = await call(op, "/api/backups/subjects/vm%3A9001/proofs", {
        method: "POST",
        json: proofBody(ok?.id ?? "x"),
      });
      expect(res.status).toBe(503);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("unreachable");
    } finally {
      h.hypervisor.setBackupsUnreachable(false);
    }
  });
});
