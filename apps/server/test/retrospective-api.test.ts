// Spec 177 over HTTP: the retrospective routes. With no miner enabled nothing is built and the
// routes say so; with miners enabled, "Run now" files a run, writes one audit row, and a decision
// on an unknown proposal is refused. Synthetic data only.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let off: Harness;
let on: Harness;
beforeAll(async () => {
  off = await startHarness({});
  on = await startHarness({ configEnv: { IP_RETRO_MINERS: "knowledge-gaps,eval-cases" } });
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

describe("retrospective routes", () => {
  it("refuse a missing session", async () => {
    expect((await on.app.request("/api/retrospective")).status).toBe(401);
  });

  it("say the retrospective is off when no miner is enabled, and run nothing", async () => {
    const op = await operatorOf(off);
    const list = await call(off, op, "GET", "/api/retrospective");
    expect(await list.json()).toEqual({ enabled: false, runs: [] });
    const run = await call(off, op, "POST", "/api/retrospective/run");
    expect(run.status).toBeGreaterThanOrEqual(400);
    expect((await off.store.query("retro-run", {}, { limit: 10 })).items).toEqual([]);
  });

  it("Run now files a run and writes one audit row for the call", async () => {
    const op = await operatorOf(on);
    const run = await call(on, op, "POST", "/api/retrospective/run");
    expect(run.status).toBe(201);
    const body = (await run.json()) as { state: string; run: { id: string; proposals: unknown[] } };
    expect(body.state).toBe("complete");
    const list = (await (await call(on, op, "GET", "/api/retrospective")).json()) as {
      enabled: boolean;
      runs: { id: string }[];
    };
    expect(list.enabled).toBe(true);
    expect(list.runs.map((r) => r.id)).toContain(body.run.id);
    const rows = (await on.audits()).filter((a) => a.tool === "retrospective.run");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.surface).toBe("ui");
  });

  it("refuses to decide a proposal that is not there", async () => {
    const op = await operatorOf(on);
    const run = (await (await call(on, op, "POST", "/api/retrospective/run")).json()) as {
      run: { id: string };
    };
    const res = await call(
      on,
      op,
      "POST",
      `/api/retrospective/runs/${encodeURIComponent(run.run.id)}/proposals/p9/accept`,
      {},
    );
    expect(res.status).toBe(404);
  });
});
