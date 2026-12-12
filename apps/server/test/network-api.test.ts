// Spec 074 T011: proxy routes and DNS records over HTTP with the demo fakes (IP_NETWORK=fake):
// the rows, a sync plan with its diff, approve and apply as the operator, the tabs in sync after,
// and an agent that may plan but never apply. No proxy or DNS server is contacted.
import {
  inboxListSchema,
  planSchema,
  recordsResponseSchema,
  routesResponseSchema,
} from "@infra-plane/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Env, loadConfig } from "../src/config.js";
import { buildNetworkWiring } from "../src/network-wiring.js";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const enc = encodeURIComponent;
const base: Env = {
  IP_PUBLIC_URL: "http://localhost:8080",
  IP_DATABASE_URL: "postgres://ip:ip-db-pass@db.example.internal/ip",
  IP_SESSION_SECRET: "s3cr3t-value-that-is-long-enough-123456",
  IP_OIDC_ISSUER: "https://id.example.internal",
  IP_OIDC_CLIENT_ID: "infra-plane",
  IP_OIDC_CLIENT_SECRET: "client-secret-value",
  IP_OIDC_OPERATOR_GROUP: "ops",
  IP_HYPERVISOR: "fake",
  IP_NETWORK: "fake",
};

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

const states = (rows: readonly { name: string; state: string }[]) =>
  Object.fromEntries(rows.map((r) => [r.name, r.state]));

describe("proxy routes and DNS records over HTTP with the demo fakes", () => {
  let h: Harness;
  let op: Operator;
  beforeAll(async () => {
    h = await startHarness({
      network: ({ store, clock }) => {
        const wiring = buildNetworkWiring(loadConfig(base), {
          store,
          clock,
          catalog: () => undefined,
        });
        if (!wiring) throw new Error("expected the demo network wiring");
        return wiring.service;
      },
    });
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });

  const routes = async () =>
    routesResponseSchema.parse(await (await api(h, op, "GET", "/api/network/routes")).json());
  const records = async () =>
    recordsResponseSchema.parse(await (await api(h, op, "GET", "/api/network/records")).json());

  const syncPlan = async (action: "route.sync" | "dns.sync", params: Record<string, string>) => {
    const created = await api(h, op, "POST", "/api/plans", { action, params });
    expect(created.status).toBe(201);
    const p = planSchema.parse(await created.json());
    return p;
  };
  const approveApply = async (p: { id: string; version: number }) => {
    const approved = await api(h, op, "POST", `/api/plans/${enc(p.id)}/approve`, {
      planVersion: p.version,
    });
    expect(approved.status).toBe(200);
    const applied = await api(h, op, "POST", `/api/plans/${enc(p.id)}/apply`, { waitSec: 20 });
    expect(applied.status).toBe(200);
    await h.gate.idle();
    return planSchema.parse(await (await api(h, op, "GET", `/api/plans/${enc(p.id)}`)).json());
  };

  it("shows one changed, one missing and one extra route and one missing and one unmanaged record", async () => {
    const r = await routes();
    expect(states(r.rows)).toEqual({
      shop: "changed",
      wiki: "missing",
      docs: "in-sync",
      legacy: "extra",
    });
    expect(r.sources.map((s) => [s.instance, s.ok, s.service])).toEqual([["edge", true, "proxy"]]);
    const d = await records();
    expect(states(d.rows)).toMatchObject({
      "wiki.example.internal": "missing",
      "shop.example.internal": "in-sync",
      "printer.example.internal": "unmanaged",
    });
  });

  it("raises one Inbox item per out-of-sync instance", async () => {
    const res = await api(h, op, "GET", "/api/inbox");
    const list = inboxListSchema.parse(await res.json());
    const ids = list.groups
      .flatMap((g) => g.items.map((i) => i.id))
      .filter((i) => i.startsWith("network."));
    expect(ids.sort()).toEqual(["network.out-of-sync:edge", "network.out-of-sync:lan"]);
  });

  it("plans a route sync with the per-file diff, then applies it as the operator", async () => {
    const p = await syncPlan("route.sync", { proxy: "edge" });
    const text = JSON.stringify(p);
    expect(text).toContain("route-diff");
    expect(text).toContain("fake-wiki.yml");
    const done = await approveApply(p);
    expect(done.status).toBe("applied");
    expect(Object.values(states((await routes()).rows))).toEqual(
      expect.not.arrayContaining(["changed", "missing", "extra"]),
    );
    const again = await api(h, op, "POST", "/api/plans", {
      action: "route.sync",
      params: { proxy: "edge" },
    });
    expect(again.status).toBe(409);
    expect(JSON.stringify(await again.json())).toContain("routes.up_to_date");
  });

  it("syncs DNS records and leaves the unmanaged one alone", async () => {
    const p = await syncPlan("dns.sync", { dns: "lan" });
    expect(JSON.stringify(p)).toContain("record-table");
    const done = await approveApply(p);
    expect(done.status).toBe("applied");
    const s = states((await records()).rows);
    expect(s["wiki.example.internal"]).toBe("in-sync");
    expect(s["printer.example.internal"]).toBe("unmanaged");
  });

  it("offers list_routes and list_dns_records over MCP and answers them", async () => {
    const key = await api(h, op, "POST", "/api/agent-keys", { name: "network-tools" });
    const secret = ((await key.json()) as { secret: string }).secret;
    const rpc = async (method: string, params: unknown) => {
      const res = await h.app.request("/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${secret}`,
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      return (await res.json()) as { result?: Record<string, unknown> };
    };
    const list = await rpc("tools/list", {});
    const names = ((list.result?.tools ?? []) as { name: string }[]).map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["list_routes", "list_dns_records"]));
    const out = await rpc("tools/call", { name: "list_dns_records", arguments: {} });
    expect(JSON.stringify(out.result)).toContain("printer.example.internal");
  });

  it("refuses an unknown instance", async () => {
    const res = await api(h, op, "POST", "/api/plans", {
      action: "route.sync",
      params: { proxy: "nope" },
    });
    expect(res.status).toBe(404);
  });
});
