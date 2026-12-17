// Spec 178 D4: token buckets per caller and per upstream (and per bundle). Over the limit: 429
// with Retry-After, JSON-RPC `gateway.rate_limited`, audited as `refused` / `rate_limited` with
// the bucket. Only calls and reads count.
import { describe, expect, it } from "vitest";
import { errOf, rpc, setup178 } from "./gateway-178-support.js";

const echo = (id = 1) => rpc(id, "tools/call", { name: "echo", arguments: {} });

describe("rate limits", () => {
  it("has no limit unless one is configured", async () => {
    const t = await setup178();
    for (let i = 0; i < 20; i++) expect((await t.call(echo(i))).status).toBe(200);
  });

  it("refuses over the per-caller limit with 429, Retry-After and the bucket in the audit", async () => {
    const t = await setup178({ demo: { limits: { perCaller: { rate: 60, burst: 2 } } } });
    expect((await t.call(echo(1))).status).toBe(200);
    expect((await t.call(echo(2))).status).toBe(200);
    const r = await t.call(echo(3));
    expect(r.status).toBe(429);
    expect(r.headers["retry-after"]).toBe("1");
    expect(errOf(r).code).toBe(-32003);
    expect(errOf(r).data.error.code).toBe("gateway.rate_limited");
    const e = (await t.entries()).at(-1);
    expect(e).toMatchObject({ outcome: "refused", reason: "rate_limited" });
    expect(e?.target).toMatchObject({ limitBucket: "caller", upstream: "demo", tool: "echo" });
    t.advance(1000);
    expect((await t.call(echo(4))).status).toBe(200);
  });

  it("limits each caller on its own", async () => {
    const t = await setup178({ demo: { limits: { perCaller: { rate: 60, burst: 1 } } } });
    const a = { key: t.keys.both.secret };
    const b = { key: t.keys.demoOnly.secret };
    expect((await t.call(echo(1), a)).status).toBe(200);
    expect((await t.call(echo(2), a)).status).toBe(429);
    expect((await t.call(echo(3), b)).status).toBe(200);
  });

  it("limits an upstream across every caller", async () => {
    const t = await setup178({ demo: { limits: { perUpstream: { rate: 60, burst: 2 } } } });
    expect((await t.call(echo(1), { key: t.keys.both.secret })).status).toBe(200);
    expect((await t.call(echo(2), { key: t.keys.demoOnly.secret })).status).toBe(200);
    const r = await t.call(echo(3), { key: t.keys.both.secret });
    expect(r.status).toBe(429);
    expect((await t.entries()).at(-1)?.target).toMatchObject({ limitBucket: "upstream" });
  });

  it("counts only calls and reads: lists, ping and initialize are free", async () => {
    const t = await setup178({ demo: { limits: { perCaller: { rate: 60, burst: 1 } } } });
    for (const m of ["initialize", "ping", "tools/list", "tools/list", "resources/list"]) {
      expect(
        (await t.call(rpc(1, m, m === "initialize" ? { protocolVersion: "2025-06-18" } : {})))
          .status,
      ).toBe(200);
    }
    expect((await t.call(echo())).status).toBe(200);
    expect((await t.call(rpc(2, "resources/read", { uri: "demo://x" }))).status).toBe(429);
  });

  it("falls back to the global defaults, and an own limit wins", async () => {
    const t = await setup178({
      limitDefaults: { perCaller: { rate: 60, burst: 1 } },
      wiki: { limits: { perCaller: { rate: 60, burst: 5 } } },
    });
    expect((await t.call(echo(1))).status).toBe(200);
    expect((await t.call(echo(2))).status).toBe(429);
    const wiki = (id: number) =>
      t.call(rpc(id, "tools/call", { name: "get_page", arguments: {} }), { upstream: "wiki" });
    for (let i = 0; i < 5; i++) expect((await wiki(i)).status).toBe(200);
    expect((await wiki(9)).status).toBe(429);
  });

  it("limits a bundle on its own, in addition to the upstream's limits", async () => {
    const t = await setup178({
      bundles: [
        { name: "triage", tools: ["ext.demo.*"], limits: { perCaller: { rate: 60, burst: 1 } } },
      ],
    });
    const call = (id: number) =>
      t.call(rpc(id, "tools/call", { name: "demo__echo", arguments: {} }), { bundle: "triage" });
    expect((await call(1)).status).toBe(200);
    const r = await call(2);
    expect(r.status).toBe(429);
    expect((await t.entries()).at(-1)?.target).toMatchObject({
      limitBucket: "bundle-caller",
      bundle: "triage",
    });
    // The upstream's own endpoint is not under the bundle's limit.
    expect((await t.call(echo(3))).status).toBe(200);
  });

  it("a notification over the limit gets the envelope and the header", async () => {
    const t = await setup178({ demo: { limits: { perCaller: { rate: 60, burst: 1 } } } });
    await t.call(echo(1));
    const r = await t.call({
      jsonrpc: "2.0",
      method: "tools/call",
      params: { name: "echo", arguments: {} },
    });
    expect(r.status).toBe(429);
    expect(r.headers["retry-after"]).toBe("1");
  });

  it("shows the limits and the fill in the registry's views, read-only", async () => {
    const t = await setup178({
      demo: { limits: { perCaller: { rate: 30, burst: 5 }, perUpstream: { rate: 60, burst: 10 } } },
      bundles: [
        { name: "b", tools: ["ext.demo.*"], limits: { perUpstream: { rate: 6, burst: 2 } } },
      ],
    });
    await t.call(echo(1));
    const demo = (await t.upstreams.get("demo"))?.limits;
    expect(demo?.perCaller).toEqual({ rate: 30, burst: 5, source: "own" });
    expect(demo?.perUpstream).toMatchObject({ rate: 60, burst: 10, available: 9 });
    expect((await t.upstreams.get("wiki"))?.limits).toEqual({ perCaller: null, perUpstream: null });
    expect((await t.bundles.get("b"))?.limits.perUpstream).toMatchObject({ available: 2 });
  });
});
