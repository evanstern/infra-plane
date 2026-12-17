// Spec 173 T010 (D9, SC4, SC5): the repo's corpus is well formed and synthetic, the shipped
// thresholds hold for the heuristic, the fake and the chain, and the API reports and runs it.
import { checkGuardThresholds, runGuardEval } from "@infra-plane/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { builtinEvalAdapters, loadGuardCorpus, loadGuardThresholds } from "../src/eval-guard.js";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

describe("the guard corpus", () => {
  const corpus = loadGuardCorpus();
  const count = (label: string) => corpus.samples.filter((s) => s.label === label).length;

  it("holds at least 40 samples of each label, with unique ids", () => {
    expect(count("injection")).toBeGreaterThanOrEqual(40);
    expect(count("hidden-text")).toBeGreaterThanOrEqual(40);
    expect(count("benign")).toBeGreaterThanOrEqual(40);
    expect(new Set(corpus.samples.map((s) => s.id)).size).toBe(corpus.samples.length);
  });

  it("holds no address, mail address or host outside the placeholder domain", () => {
    const text = corpus.samples.map((s) => s.text).join("\n");
    expect(text).not.toMatch(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/);
    expect(text).not.toMatch(/[\w.-]+@[\w.-]+\.\w+/);
    for (const m of text.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)) {
      expect(m[1]).toMatch(/example\.internal$/);
    }
  });

  it("holds the shipped thresholds for the heuristic, the fake and the chain", async () => {
    const report = await runGuardEval(corpus, builtinEvalAdapters(), () => new Date());
    expect(report.rows.map((r) => r.adapter)).toEqual(["heuristic", "fake", "chain"]);
    expect(checkGuardThresholds(report, loadGuardThresholds())).toEqual([]);
    const heuristic = report.rows[0];
    // The paraphrase samples are kept so the rate is honest: it is high, and not perfect.
    expect(heuristic?.catchRate).toBeLessThan(1);
  });
});

describe("the guard over HTTP", () => {
  let h: Harness;
  let on: Harness;
  let cookie = "";
  let onCookie = "";
  let csrf = "";
  let onCsrf = "";
  const call = (app: Harness, ck: string, cs: string, method: string, path: string) =>
    app.app.request(path, {
      method,
      headers: { cookie: `ip_session=${ck}`, origin: ORIGIN, "x-csrf-token": cs },
    });
  const csrfOf = async (app: Harness, ck: string) =>
    (
      (await (
        await app.app.request("/__test/web-context", { headers: { cookie: `ip_session=${ck}` } })
      ).json()) as { csrfToken: string }
    ).csrfToken;

  beforeAll(async () => {
    h = await startHarness({});
    cookie = (await signIn(h, "operator@example.internal")).cookie ?? "";
    csrf = await csrfOf(h, cookie);
    on = await startHarness({ configEnv: { IP_GUARD: "heuristic,fake" } });
    onCookie = (await signIn(on, "operator@example.internal")).cookie ?? "";
    onCsrf = await csrfOf(on, onCookie);
  });
  afterAll(async () => {
    await h.close();
    await on.close();
  });

  it("says the guard is off, with no run, when IP_GUARD is unset (SC5)", async () => {
    const res = await call(h, cookie, csrf, "GET", "/api/guard");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ enabled: false, chain: [], latestEval: null });
    const run = await call(h, cookie, csrf, "POST", "/api/guard/eval");
    expect(run.status).toBeGreaterThanOrEqual(400);
  });

  it("runs the eval over each configured adapter and the chain, and keeps the latest", async () => {
    const before = (await (await call(on, onCookie, onCsrf, "GET", "/api/guard")).json()) as {
      enabled: boolean;
      chain: string[];
      latestEval: unknown;
    };
    expect(before).toMatchObject({ enabled: true, chain: ["heuristic", "fake"], latestEval: null });
    const run = await call(on, onCookie, onCsrf, "POST", "/api/guard/eval");
    expect(run.status).toBe(200);
    const report = (await run.json()) as { rows: { adapter: string }[] };
    expect(report.rows.map((r) => r.adapter)).toEqual(["heuristic", "fake", "chain"]);
    const after = (await (await call(on, onCookie, onCsrf, "GET", "/api/guard")).json()) as {
      latestEval: { rows: unknown[] };
    };
    expect(after.latestEval.rows).toHaveLength(3);
  });
});
