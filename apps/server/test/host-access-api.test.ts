// Spec 064 T001: /api/host-access over HTTP: list, put, disable, enable, reset and test, audited,
// with a stale version answering 409 host_access.conflict, and no key value in any response or
// audit entry.
import { randomBytes } from "node:crypto";
import { hostAccessListSchema, hostAccessTestResultSchema } from "@infra-plane/contracts";
import { createDemoHostActions, createDemoHostFacts } from "@infra-plane/host-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const SENTINEL = `sentinel-${randomBytes(18).toString("hex")}`;
const LINE = `vm-5.example.internal ssh-ed25519 ${"E".repeat(43)}`;
const hostBody = (expectedVersion: number | null, over: object = {}) => ({
  expectedVersion,
  address: "vm-5.example.internal",
  port: 22,
  hygiene: { user: "ip-hygiene", keyRef: { kind: "env", name: "IP_KEY_HYGIENE" }, sudo: false },
  patch: { user: "ip-patch", keyRef: { kind: "env", name: "IP_KEY_PATCH" } },
  knownHosts: [LINE],
  ...over,
});

let h: Harness;
let bare: Harness;
let cookie = "";
let csrf = "";
let bareCookie = "";
let bareCsrf = "";

const call = (hh: Harness, method: string, path: string, json?: unknown) =>
  hh.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${hh === bare ? bareCookie : cookie}`,
      origin: ORIGIN,
      "x-csrf-token": hh === bare ? bareCsrf : csrf,
      ...(json !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
  });

beforeAll(async () => {
  const facts = createDemoHostFacts();
  h = await startHarness({
    hygienePort: facts,
    hostActionsPort: createDemoHostActions({ facts }),
    hostEnv: { IP_KEY_HYGIENE: SENTINEL },
  });
  bare = await startHarness();
  const r = await signIn(h, "operator@example.internal");
  cookie = r.cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
  bareCookie = (await signIn(bare, "operator@example.internal")).cookie ?? "";
  const bareCtx = await bare.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${bareCookie}` },
  });
  bareCsrf = ((await bareCtx.json()) as { csrfToken: string }).csrfToken;
});
afterAll(async () => {
  await h.close();
  await bare.close();
});

describe("/api/host-access", () => {
  it("starts empty and writable", async () => {
    const list = hostAccessListSchema.parse(
      await (await call(h, "GET", "/api/host-access")).json(),
    );
    expect(list).toEqual({ mode: "ssh", readOnly: false, note: null, hosts: [] });
  });

  it("puts a host, lists it with sources and status, and the missing patch key is named", async () => {
    const res = await call(h, "PUT", "/api/host-access/vm:9001", hostBody(null));
    expect(res.status).toBe(200);
    const view = (await res.json()) as { version: number; status: string; origin: string };
    expect(view).toMatchObject({
      version: 1,
      origin: "app",
      status: "key-not-available:IP_KEY_PATCH",
    });
    const list = hostAccessListSchema.parse(
      await (await call(h, "GET", "/api/host-access")).json(),
    );
    expect(list.hosts).toHaveLength(1);
    expect(list.hosts[0]?.sources.address).toBe("app");
  });

  it("a stale or repeated create is 409 host_access.conflict with the stored host in details", async () => {
    const res = await call(h, "PUT", "/api/host-access/vm:9001", hostBody(null));
    expect(res.status).toBe(409);
    const body = (await res.json()) as {
      error: { code: string; details: { current: { version: number } } };
    };
    expect(body.error.code).toBe("host_access.conflict");
    expect(body.error.details.current.version).toBe(1);
    expect((await call(h, "PUT", "/api/host-access/vm:9001", hostBody(5))).status).toBe(409);
  });

  it("refuses bad input as 400 without echoing values", async () => {
    const bad = await call(
      h,
      "PUT",
      "/api/host-access/vm:9001",
      hostBody(1, { hygiene: { user: "u", keyRef: { kind: "env", name: `lower-${SENTINEL}` } } }),
    );
    expect(bad.status).toBe(400);
    expect(JSON.stringify(await bad.json())).not.toContain(SENTINEL);
    expect((await call(h, "PUT", "/api/host-access/stack:a", hostBody(null))).status).toBe(400);
    expect(
      (await call(h, "PUT", "/api/host-access/vm:9001", hostBody(1, { knownHosts: ["junk"] })))
        .status,
    ).toBe(400);
  });

  it("test connection runs one read-only collection and answers the result word and time", async () => {
    const res = await call(h, "POST", "/api/host-access/vm:9001/test");
    expect(res.status).toBe(200);
    const out = hostAccessTestResultSchema.parse(await res.json());
    expect(out).toMatchObject({ entity: "vm:9001", result: "ok", detail: null });
    expect(Number.isNaN(Date.parse(out.at))).toBe(false);
    expect((await call(h, "POST", "/api/host-access/vm:9999/test")).status).toBe(404);
  });

  it("disables, enables and resets, and a disabled host tests as disabled", async () => {
    const off = await call(h, "POST", "/api/host-access/vm:9001/disable", {});
    expect((await off.json()) as object).toMatchObject({ enabled: false, status: "disabled" });
    const t = hostAccessTestResultSchema.parse(
      await (await call(h, "POST", "/api/host-access/vm:9001/test")).json(),
    );
    expect(t.result).toBe("disabled");
    const on = await call(h, "POST", "/api/host-access/vm:9001/enable", {});
    expect(((await on.json()) as { enabled: boolean }).enabled).toBe(true);
    const stale = await call(h, "POST", "/api/host-access/vm:9001/disable", { expectedVersion: 1 });
    expect(stale.status).toBe(409);
    const gone = await call(h, "DELETE", "/api/host-access/vm:9001");
    expect(gone.status).toBe(200);
    expect(((await gone.json()) as { host: unknown }).host).toBeNull();
    expect((await call(h, "DELETE", "/api/host-access/vm:9001")).status).toBe(404);
  });

  it("every call is audited, and neither a response nor an audit entry holds a key value", async () => {
    const audits = await h.audits();
    const tools = audits.map((a) => a.tool).filter((t) => t.startsWith("host_access."));
    for (const t of [
      "host_access.list",
      "host_access.set",
      "host_access.test",
      "host_access.disable",
      "host_access.enable",
      "host_access.reset",
    ]) {
      expect(tools).toContain(t);
    }
    const refused = audits.filter((a) => a.tool === "host_access.set" && a.outcome === "refused");
    expect(refused.length).toBeGreaterThan(0);
    expect(JSON.stringify(audits)).not.toContain(SENTINEL);
  });

  it("without hygiene the list is empty and read-only, and a write is refused", async () => {
    const list = (await (await call(bare, "GET", "/api/host-access")).json()) as {
      readOnly: boolean;
      hosts: unknown[];
    };
    expect(list).toMatchObject({ mode: "none", readOnly: true, hosts: [] });
    const res = await call(bare, "PUT", "/api/host-access/vm:9001", hostBody(null));
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "host_access.read_only",
    );
  });

  it("needs an operator session", async () => {
    const res = await h.app.request("/api/host-access", { method: "GET" });
    expect(res.status).toBe(401);
  });
});

describe("/api/host-access: the drill account (spec 082)", () => {
  it("stores and serves a drill account like the patch account, naming its missing key", async () => {
    const drill = { user: "ip-drill", keyRef: { kind: "env", name: "IP_KEY_DRILL" } };
    const res = await call(
      h,
      "PUT",
      "/api/host-access/vm:9007",
      hostBody(null, { patch: undefined, drill }),
    );
    expect(res.status).toBe(200);
    const view = (await res.json()) as {
      drill: unknown;
      status: string;
      sources: { drillUser: string; drillKey: string };
    };
    expect(view.drill).toEqual(drill);
    expect(view.sources).toMatchObject({ drillUser: "app", drillKey: "app" });
    expect(view.status).toBe("key-not-available:IP_KEY_DRILL");
    const list = hostAccessListSchema.parse(
      await (await call(h, "GET", "/api/host-access")).json(),
    );
    expect(list.hosts.find((x) => x.entity === "vm:9007")?.drill).toEqual(drill);
  });

  it("refuses a half drill account as 400", async () => {
    const res = await call(
      h,
      "PUT",
      "/api/host-access/vm:9007",
      hostBody(1, { drill: { user: "ip-drill" } }),
    );
    expect(res.status).toBe(400);
  });
});

describe("/api/host-access: the runbook account (spec 119 SC6)", () => {
  it("stores and serves a runbook account like the others, naming its missing key", async () => {
    const runbook = { user: "ip-runbook", keyRef: { kind: "env", name: "IP_KEY_RUNBOOK" } };
    const res = await call(
      h,
      "PUT",
      "/api/host-access/vm:9008",
      hostBody(null, { patch: undefined, runbook }),
    );
    expect(res.status).toBe(200);
    const view = (await res.json()) as {
      runbook: unknown;
      patch: unknown;
      drill: unknown;
      status: string;
      sources: { runbookUser: string; runbookKey: string };
    };
    expect(view.runbook).toEqual(runbook);
    expect(view.patch).toBeNull();
    expect(view.drill).toBeNull();
    expect(view.sources).toMatchObject({ runbookUser: "app", runbookKey: "app" });
    expect(view.status).toBe("key-not-available:IP_KEY_RUNBOOK");
    const list = hostAccessListSchema.parse(
      await (await call(h, "GET", "/api/host-access")).json(),
    );
    expect(list.hosts.find((x) => x.entity === "vm:9008")?.runbook).toEqual(runbook);
  });

  it("refuses a half runbook account as 400, and a stray field", async () => {
    for (const runbook of [
      { user: "ip-runbook" },
      { user: "u", keyRef: { kind: "env", name: "IP_K" }, x: 1 },
    ]) {
      const res = await call(h, "PUT", "/api/host-access/vm:9008", hostBody(1, { runbook }));
      expect(res.status).toBe(400);
    }
  });

  it("removing the account (a PUT without it) drops it from the host", async () => {
    const res = await call(h, "PUT", "/api/host-access/vm:9008", hostBody(1, { patch: undefined }));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { runbook: unknown }).runbook).toBeNull();
  });
});
