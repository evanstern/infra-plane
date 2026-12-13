// T035: the three surfaces (/auth, /api, /mcp) and the store guard, end to end over app.request,
// with the real OIDC adapter against the fake issuer. The audit chain is checked last.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, setCookies, signIn, startHarness } from "./harness.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  await h.close();
});

const OPERATOR = "operator@example.internal";
const VIEWER = "viewer@example.internal";

interface Operator {
  readonly cookie: string;
  readonly csrf: string;
}

const signInOperator = async (): Promise<Operator> => {
  const r = await signIn(h, OPERATOR);
  expect(r.status).toBe(302);
  if (!r.cookie) throw new Error("no session cookie");
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${r.cookie}` },
  });
  const body = (await ctx.json()) as { csrfToken: string };
  return { cookie: r.cookie, csrf: body.csrfToken };
};

const api = (op: Operator, path: string, init: RequestInit & { json?: unknown } = {}) => {
  const headers = new Headers(init.headers);
  headers.set("cookie", `ip_session=${op.cookie}`);
  if (!headers.has("origin")) headers.set("origin", ORIGIN);
  if (!headers.has("x-csrf-token")) headers.set("x-csrf-token", op.csrf);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set("content-type", "application/json");
    body = JSON.stringify(init.json);
  }
  return h.app.request(path, { ...init, headers, body: body ?? null });
};

const createKey = async (op: Operator, name: string) => {
  const res = await api(op, "/api/agent-keys", { method: "POST", json: { name } });
  expect(res.status).toBe(201);
  return (await res.json()) as { key: { id: string; prefix: string }; secret: string };
};

let rpcId = 0;
const mcp = (headers: Record<string, string>, method: string, params: unknown) =>
  h.app.request("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...headers,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });

const initialize = (headers: Record<string, string>) =>
  mcp(headers, "initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "surfaces-test", version: "0" },
  });

const lastAudit = async () => {
  const all = await h.audits();
  return all[all.length - 1];
};

describe("operator sign-in", () => {
  it("round-trips through the issuer and creates a session", async () => {
    const r = await signIn(h, OPERATOR, "/vms?node=pve1");
    expect(r.status).toBe(302);
    expect(r.location).toBe("/vms?node=pve1");
    expect(r.cookie).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const cookieLine = r.setCookieHeaders.find((l) => l.startsWith("ip_session="));
    expect(cookieLine).toMatch(/HttpOnly/);
    expect(cookieLine).toMatch(/SameSite=Lax/);
    expect(cookieLine).toMatch(/Path=\//);
    // http://localhost public URL: not Secure (any other host gets Secure).
    expect(cookieLine).not.toMatch(/Secure/);

    const ctx = await h.app.request("/__test/web-context", {
      headers: { cookie: `ip_session=${r.cookie}` },
    });
    const body = (await ctx.json()) as { identity: { subject: string }; csrfToken: string };
    expect(body.identity.subject).toBe("fake-operator");
    expect(body.csrfToken).toMatch(/^[A-Za-z0-9_-]{43}$/);

    // The store holds only the token's hash.
    const sessions = await h.store.query("session", {}, { limit: 50 });
    expect(JSON.stringify(sessions.items)).not.toContain(r.cookie);

    const audit = (await h.audits()).filter((e) => e.tool === "sign_in");
    expect(audit.at(-1)).toMatchObject({
      outcome: "allowed",
      actor: { kind: "operator", subject: "fake-operator" },
      surface: "ui",
    });
  });

  it("sends an off-site returnTo home instead", async () => {
    for (const evil of ["//evil.example.internal/x", "/\\evil.example.internal", "https://x"]) {
      const r = await signIn(h, OPERATOR, evil);
      expect(r.location).toBe("/");
    }
  });

  it("refuses a viewer with a 403 page and audits the subject only", async () => {
    const r = await signIn(h, VIEWER);
    expect(r.status).toBe(403);
    expect(r.cookie).toBeUndefined();
    expect(r.body).toContain("not an infra-plane operator");
    const entry = await lastAudit();
    expect(entry).toMatchObject({
      tool: "sign_in",
      outcome: "refused",
      actor: { kind: "anonymous" },
      reason: 'subject "fake-viewer" is not an operator',
    });
    expect(JSON.stringify(entry)).not.toContain("viewer@example.internal");
  });

  it("refuses a callback without the signed sign-in cookie", async () => {
    const res = await h.app.request("/auth/callback?code=x&state=y");
    expect(res.status).toBe(400);
    expect(await lastAudit()).toMatchObject({ tool: "sign_in", outcome: "refused" });
    const forged = await h.app.request("/auth/callback?code=x&state=y", {
      headers: { cookie: "ip_signin=%7B%7D.forged-signature" },
    });
    expect(forged.status).toBe(400);
  });

  it("signs out with the form-field CSRF token and kills the session", async () => {
    const op = await signInOperator();
    const noToken = await h.app.request("/auth/sign-out", {
      method: "POST",
      headers: {
        cookie: `ip_session=${op.cookie}`,
        origin: ORIGIN,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: "",
    });
    expect(noToken.status).toBe(403);

    const res = await h.app.request("/auth/sign-out", {
      method: "POST",
      headers: {
        cookie: `ip_session=${op.cookie}`,
        origin: ORIGIN,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ csrf: op.csrf }).toString(),
    });
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toMatch(new RegExp(`^${h.issuer.issuer}/end_session`));
    expect(setCookies(res).ip_session).toBe("");
    expect((await api(op, "/api/agent-keys")).status).toBe(401);
    expect((await h.audits()).some((e) => e.tool === "sign_out" && e.outcome === "succeeded")).toBe(
      true,
    );
  });

  it("expires a session after an hour idle", async () => {
    const op = await signInOperator();
    h.advance(30 * 60 * 1000);
    expect((await api(op, "/api/agent-keys")).status).toBe(200);
    h.advance(59 * 60 * 1000); // touched at +30 min, so +89 min is 59 min idle
    expect((await api(op, "/api/agent-keys")).status).toBe(200);
    h.advance(61 * 60 * 1000);
    expect((await api(op, "/api/agent-keys")).status).toBe(401);
  });
});

describe("/api", () => {
  it("requires a session and audits the refusal", async () => {
    const res = await h.app.request("/api/agent-keys");
    expect(res.status).toBe(401);
    expect(await lastAudit()).toMatchObject({
      outcome: "refused",
      actor: { kind: "anonymous" },
      reason: "no operator session",
    });
  });

  it("refuses a state change without the CSRF token or from another origin", async () => {
    const op = await signInOperator();
    const missing = await api(op, "/api/agent-keys", {
      method: "POST",
      json: { name: "x" },
      headers: { "x-csrf-token": "" },
    });
    expect(missing.status).toBe(403);
    const crossSite = await api(op, "/api/agent-keys", {
      method: "POST",
      json: { name: "x" },
      headers: { origin: "http://evil.example.internal" },
    });
    expect(crossSite.status).toBe(403);
    expect(await lastAudit()).toMatchObject({
      outcome: "refused",
      actor: { kind: "operator", subject: "fake-operator" },
      reason: "Origin missing or not same-origin",
    });
    const noHeader = new Headers({
      cookie: `ip_session=${op.cookie}`,
      origin: ORIGIN,
      "content-type": "application/json",
    });
    const absent = await h.app.request("/api/agent-keys", {
      method: "POST",
      headers: noHeader,
      body: JSON.stringify({ name: "x" }),
    });
    expect(absent.status).toBe(403);
    expect(await lastAudit()).toMatchObject({ reason: "CSRF token missing" });
  });

  it("refuses any bearer token, even beside a valid session, and audits it", async () => {
    const op = await signInOperator();
    const { secret } = await createKey(op, "borrower");
    const res = await api(op, "/api/agent-keys", {
      headers: { authorization: `Bearer ${secret}` },
    });
    expect(res.status).toBe(401);
    const entry = await lastAudit();
    expect(entry).toMatchObject({
      outcome: "refused",
      surface: "ui",
      actor: { kind: "anonymous" },
    });
    expect(JSON.stringify(entry)).not.toContain(secret);
  });

  it("audits an Authorization refusal under the full mounted path, without the query", async () => {
    const before = (await h.audits()).length;
    const res = await h.app.request("/api/plans/xyz?a=1", {
      headers: { authorization: "Bearer something" },
    });
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: { code: "unauthenticated" } });
    const fresh = (await h.audits()).slice(before);
    expect(fresh).toHaveLength(1);
    expect(fresh[0]).toMatchObject({
      tool: "GET /api/plans/xyz",
      outcome: "refused",
      surface: "ui",
      actor: { kind: "anonymous" },
    });
    expect(fresh[0]?.reason).toMatch(/not accepted on \/api/);
  });

  it("creates, lists and revokes agent keys in the agreed shapes", async () => {
    const op = await signInOperator();
    const created = await createKey(op, "ci-agent");
    expect(created.secret).toMatch(/^ipk_[0-9A-Za-z]{8}_[0-9A-Za-z]{32}$/);
    expect(Object.keys(created.key).sort()).toEqual(
      [
        "createdAt",
        "id",
        "lastUsedAt",
        "name",
        "prRepos",
        "prefix",
        "revokedAt",
        "tier",
        "toolSet",
        "upstreams",
      ].sort(),
    );

    const list = (await (await api(op, "/api/agent-keys")).json()) as {
      keys: { id: string; name: string; createdAt: string; revokedAt: string | null }[];
    };
    const listed = list.keys.find((k) => k.id === created.key.id);
    expect(listed).toMatchObject({ name: "ci-agent", revokedAt: null });
    expect(listed?.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(JSON.stringify(list)).not.toContain(created.secret);

    const revoked = await api(op, `/api/agent-keys/${encodeURIComponent(created.key.id)}/revoke`, {
      method: "POST",
    });
    expect(revoked.status).toBe(200);
    const body = (await revoked.json()) as { key: { revokedAt: string | null } };
    expect(body.key.revokedAt).toMatch(/^\d{4}-/);

    const missing = await api(op, "/api/agent-keys/urn%3Ainfra-plane%3Aagent-key%3Anope/revoke", {
      method: "POST",
    });
    expect(missing.status).toBe(404);
    const bad = await api(op, "/api/agent-keys", { method: "POST", json: { name: "  " } });
    expect(bad.status).toBe(400);

    const audit = await h.audits();
    expect(JSON.stringify(audit)).not.toContain(created.secret);
    expect(audit.some((e) => e.tool === "agent_key.create" && e.outcome === "succeeded")).toBe(
      true,
    );
    expect(audit.some((e) => e.tool === "agent_key.revoke" && e.outcome === "succeeded")).toBe(
      true,
    );
  });
});

describe("/mcp", () => {
  it("refuses an operator session cookie and audits it", async () => {
    const op = await signInOperator();
    const res = await initialize({ cookie: `ip_session=${op.cookie}` });
    expect(res.status).toBe(401);
    expect(await lastAudit()).toMatchObject({
      surface: "mcp",
      outcome: "refused",
      actor: { kind: "anonymous" },
    });
  });

  it("refuses a request with no credentials and audits it", async () => {
    const res = await initialize({});
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toMatch(/^Bearer/);
    expect(await lastAudit()).toMatchObject({ surface: "mcp", reason: "no agent key" });
  });

  it("lets a valid agent key call whoami, audited as the agent", async () => {
    const op = await signInOperator();
    const { key, secret } = await createKey(op, "whoami-agent");
    const auth = { authorization: `Bearer ${secret}` };

    const init = await initialize(auth);
    expect(init.status).toBe(200);
    const initBody = (await init.json()) as { result: { serverInfo: { name: string } } };
    expect(initBody.result.serverInfo.name).toBe("infra-plane");

    const list = await mcp(auth, "tools/list", {});
    const tools = (await list.json()) as { result: { tools: { name: string }[] } };
    expect(tools.result.tools.map((t) => t.name)).toContain("whoami");

    const call = await mcp({ ...auth, "mcp-protocol-version": "2025-06-18" }, "tools/call", {
      name: "whoami",
      arguments: {},
    });
    expect(call.status).toBe(200);
    const result = (await call.json()) as {
      result: { structuredContent: { keyId: string; name: string }; isError?: boolean };
    };
    expect(result.result.isError).toBeFalsy();
    expect(result.result.structuredContent).toEqual({ keyId: key.id, name: "whoami-agent" });

    const entries = (await h.audits()).filter((e) => e.tool === "whoami");
    expect(entries.map((e) => e.outcome)).toEqual(["allowed", "succeeded"]);
    for (const e of entries) {
      expect(e).toMatchObject({ surface: "mcp", actor: { kind: "agent", keyId: key.id } });
    }

    // A session cookie beside a valid bearer does not matter: the key decides.
    const both = await mcp({ ...auth, cookie: `ip_session=${op.cookie}` }, "tools/list", {});
    expect(both.status).toBe(200);
  });

  it("refuses a revoked key", async () => {
    const op = await signInOperator();
    const { key, secret } = await createKey(op, "short-lived");
    expect((await initialize({ authorization: `Bearer ${secret}` })).status).toBe(200);
    await api(op, `/api/agent-keys/${encodeURIComponent(key.id)}/revoke`, { method: "POST" });
    const res = await initialize({ authorization: `Bearer ${secret}` });
    expect(res.status).toBe(401);
    expect(await lastAudit()).toMatchObject({
      surface: "mcp",
      outcome: "refused",
      reason: "agent key invalid or revoked",
    });
    expect(JSON.stringify(await h.audits())).not.toContain(secret);
  });
});

describe("backup tools (spec 030)", () => {
  const toolCall = async (secret: string, name: string, args: unknown) => {
    const res = await mcp(
      { authorization: `Bearer ${secret}`, "mcp-protocol-version": "2025-06-18" },
      "tools/call",
      { name, arguments: args },
    );
    return (await res.json()) as {
      result: { isError?: boolean; structuredContent?: Record<string, unknown> };
    };
  };

  it("lists backups, filters to flagged subjects, and reads one subject, all audited", async () => {
    const op = await signInOperator();
    const { secret } = await createKey(op, "backup-reader");
    const all = await toolCall(secret, "list_backups", {});
    const state = all.result.structuredContent as {
      subjects: { subject: { key: string }; flags: string[] }[];
      sources: unknown[];
    };
    expect(state.subjects.map((s) => s.subject.key)).toContain("vm:9001");
    expect(state.sources).toHaveLength(1);
    const flagged = (await toolCall(secret, "list_backups", { flaggedOnly: true })).result
      .structuredContent as { subjects: { flags: string[] }[] };
    expect(flagged.subjects.length).toBeGreaterThan(0);
    expect(flagged.subjects.length).toBeLessThan(state.subjects.length);
    expect(flagged.subjects.every((s) => s.flags.length > 0)).toBe(true);

    const one = await toolCall(secret, "get_backup_subject", { key: "vm:9002" });
    expect(one.result.isError).toBeFalsy();
    expect(one.result.structuredContent).toMatchObject({ subject: { key: "vm:9002" } });

    const missing = await toolCall(secret, "get_backup_subject", { key: "vm:424242" });
    expect(missing.result.isError).toBe(true);
    const entries = (await h.audits()).filter((e) => e.tool === "get_backup_subject");
    expect(entries.map((e) => e.outcome)).toEqual(["allowed", "succeeded", "allowed", "refused"]);
  });

  it("offers no tool that records a restore proof (FR-018) and names vm.backup in plan_change", async () => {
    const op = await signInOperator();
    const { secret } = await createKey(op, "backup-surface");
    const list = await mcp({ authorization: `Bearer ${secret}` }, "tools/list", {});
    const tools = (
      (await list.json()) as { result: { tools: { name: string; description?: string }[] } }
    ).result.tools;
    const names = tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["list_backups", "get_backup_subject"]));
    expect(names.filter((n) => /proof|restore|record/i.test(n))).toEqual([]);
    for (const n of ["list_backups", "get_backup_subject"]) {
      const t = tools.find((x) => x.name === n) as { annotations?: { readOnlyHint?: boolean } };
      expect(t.annotations?.readOnlyHint).toBe(true);
    }
    expect(tools.find((t) => t.name === "plan_change")?.description).toContain("vm.backup");
  });
});

describe("store guard and health", () => {
  it("reports health", async () => {
    const res = await h.app.request("/healthz");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, store: true, hypervisor: true });
  });

  it("answers 503 everywhere but /healthz while the store is down", async () => {
    const op = await signInOperator();
    h.setStoreUp(false);
    h.advance(2500); // past the 2 s ping cache
    try {
      for (const res of [
        await api(op, "/api/agent-keys"),
        await initialize({ authorization: "Bearer ipk_x" }),
        await h.app.request("/auth/sign-in"),
        await h.app.request("/"),
      ]) {
        expect(res.status).toBe(503);
        expect(await res.json()).toMatchObject({ error: { code: "store-unavailable" } });
      }
      const health = await h.app.request("/healthz");
      expect(health.status).toBe(200);
      expect(await health.json()).toMatchObject({ ok: false, store: false });
    } finally {
      h.setStoreUp(true);
      h.advance(2500);
    }
    expect((await api(op, "/api/agent-keys")).status).toBe(200);
  });
});

describe("audit", () => {
  it("verifies the whole chain intact after every surface above", async () => {
    const entries = await h.audits();
    expect(entries.length).toBeGreaterThan(20);
    expect(await h.verifyAudit()).toEqual({ intact: true });
  });
});
