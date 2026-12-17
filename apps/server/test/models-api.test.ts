// Spec 122 D2, D3, D4 over HTTP: /api/models lists the file's providers and roles, the app's
// records override them with no restart, local-only refuses a public address, the judge check
// runs over the calibration cases, and no key value appears in any response.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { modelListSchema } from "@infra-plane/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const dir = mkdtempSync(join(tmpdir(), "models-api-"));
const file = join(dir, "llm.yaml");
writeFileSync(
  file,
  `providers:
  local-fake:
    adapter: fake
    url: http://127.0.0.1:11434/v1
  cloud-fake:
    adapter: fake
    url: https://203.0.113.7/v1
roles:
  answer: { provider: local-fake, model: demo-small }
  draft: { provider: cloud-fake, model: demo-cloud }
`,
);

let h: Harness;
let cookie = "";
let csrf = "";

const call = (method: string, path: string, json?: unknown) =>
  h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${cookie}`,
      origin: ORIGIN,
      "x-csrf-token": csrf,
      ...(json !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
  });

const list = async () => modelListSchema.parse(await (await call("GET", "/api/models")).json());

beforeAll(async () => {
  h = await startHarness({ configEnv: { IP_LLM_FILE: file } });
  cookie = (await signIn(h, "operator@example.internal")).cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
});
afterAll(async () => {
  await h.close();
});

describe("/api/models", () => {
  it("lists the file's providers and roles, and the off-LAN report names the cloud provider", async () => {
    const l = await list();
    expect(l.fromFile).toBe(true);
    expect(l.providers.map((p) => [p.name, p.source, p.local])).toEqual([
      ["cloud-fake", "file", false],
      ["local-fake", "file", true],
    ]);
    expect(l.roles.find((r) => r.role === "draft")).toMatchObject({
      provider: "cloud-fake",
      model: "demo-cloud",
    });
    expect(l.roles.find((r) => r.role === "judge")).toMatchObject({
      provider: "local-fake",
      fallback: true,
    });
    // Fake providers send nothing anywhere, so the report has no model entry for them.
    expect(l.offLan.filter((i) => i.kind === "model")).toEqual([]);
  });

  it("sets a role in the app and the next call sees it, with a stale version a 409", async () => {
    const put = await call("PUT", "/api/models/roles/judge", {
      value: { provider: "cloud-fake", model: "judge-cloud" },
    });
    expect(put.status).toBe(200);
    expect(await put.json()).toMatchObject({ role: "judge", source: "app", version: 1 });
    const stale = await call("PUT", "/api/models/roles/judge", {
      expectedVersion: 7,
      value: null,
    });
    expect(stale.status).toBe(409);
    const body = (await stale.json()) as {
      error: { code: string; details?: { current?: unknown } };
    };
    expect(body.error.code).toBe("models.conflict");
    expect(body.error.details?.current).toBeDefined();
    const dropped = await call("PUT", "/api/models/roles/judge", { value: null });
    expect(dropped.status).toBe(200);
    expect((await list()).roles.find((r) => r.role === "judge")?.source).toBe("file");
  });

  it("adds, tests and removes a provider; keys are only ever named", async () => {
    const add = await call("PUT", "/api/models/providers/lan-box", {
      expectedVersion: null,
      adapter: "fake",
      url: "http://10.1.2.3:8000/v1",
      keyEnv: "LAN_BOX_KEY",
    });
    expect(add.status).toBe(200);
    expect(await add.json()).toMatchObject({
      name: "lan-box",
      source: "app",
      key: { kind: "env", name: "LAN_BOX_KEY" },
      keyAvailable: false,
    });
    const test = await call("POST", "/api/models/providers/lan-box/test", { model: "m" });
    expect(await test.json()).toMatchObject({ name: "lan-box", ok: true });
    const bad = await call("PUT", "/api/models/providers/bad name", {
      expectedVersion: null,
      url: "http://10.1.2.3/v1",
    });
    expect(bad.status).toBe(400);
    const rm = await call("DELETE", "/api/models/providers/lan-box", {});
    expect(rm.status).toBe(200);
    expect((await list()).providers.map((p) => p.name)).not.toContain("lan-box");
  });

  it("local-only is refused while a provider is public, naming the address", async () => {
    const res = await call("PUT", "/api/models/local-only", { localOnly: true });
    expect(res.status).toBe(409);
    const body = (await res.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("models.not_local");
    expect(body.error.message).toContain("203.0.113.7");
  });

  it("runs the judge check, stores both rates, and holds each to its own bar", async () => {
    const before = await call("GET", "/api/models/judge-check");
    expect(await before.json()).toEqual({
      check: null,
      minAgreement: 0.9,
      minTpr: 0.9,
      minTnr: 0.9,
    });
    const run = await call("POST", "/api/models/judge-check", {});
    expect(run.status).toBe(200);
    const check = (await run.json()) as {
      agreement: number;
      total: number;
      stale: boolean;
      legacy: boolean;
      below: string[];
      tpr: { hits: number; total: number; low: number; high: number };
      tnr: { hits: number; total: number };
    };
    expect(check.total).toBeGreaterThanOrEqual(80);
    expect(check.tpr.total).toBeGreaterThanOrEqual(40);
    expect(check.tnr.total).toBeGreaterThanOrEqual(40);
    // The demo judge is a word-overlap fake: it accepts the good claims and is fooled by the
    // near-misses, so only the TPR bar is missed.
    expect(check.tnr.hits / check.tnr.total).toBeGreaterThanOrEqual(0.9);
    expect(check.below).toEqual(["tpr"]);
    expect(check.tpr.low).toBeLessThan(check.tpr.hits / check.tpr.total);
    expect(check.tpr.high).toBeGreaterThan(check.tpr.hits / check.tpr.total);
    expect(check.legacy).toBe(false);
    expect(check.stale).toBe(false);
    expect((await list()).judge.check?.agreement).toBe(check.agreement);
    // The demo judge pauses 250 ms per verdict: 90 cases, four at a time.
  }, 30_000);

  it("no response holds a key value", async () => {
    const text = JSON.stringify(await list());
    expect(text).not.toMatch(/LAN_BOX_KEY.*value|apiKey/);
  });
});

describe("the panel's view of tools (SPEC 11.14)", () => {
  const profile = async (hh: Harness, ck: string) =>
    (await (
      await hh.app.request("/api/assist/profiles/base", {
        headers: { cookie: `ip_session=${ck}`, origin: ORIGIN },
      })
    ).json()) as { toolsAvailable?: boolean };

  it("says tools are not available when the tools role's provider has them off", async () => {
    const off = join(dir, "off.yaml");
    writeFileSync(
      off,
      `providers:
  plain:
    adapter: fake
    url: http://127.0.0.1:11434/v1
    toolCalling: off
roles:
  answer: { provider: plain, model: small }
`,
    );
    const hh = await startHarness({ configEnv: { IP_LLM_FILE: off } });
    try {
      const ck = (await signIn(hh, "operator@example.internal")).cookie ?? "";
      expect((await profile(hh, ck)).toolsAvailable).toBe(false);
    } finally {
      await hh.close();
    }
  });

  it("says they are when the provider has them on", async () => {
    const on = join(dir, "on.yaml");
    writeFileSync(
      on,
      `providers:
  tooled:
    adapter: fake
    url: http://127.0.0.1:11434/v1
    toolCalling: on
roles:
  answer: { provider: tooled, model: small }
`,
    );
    const hh = await startHarness({ configEnv: { IP_LLM_FILE: on } });
    try {
      const ck = (await signIn(hh, "operator@example.internal")).cookie ?? "";
      expect((await profile(hh, ck)).toolsAvailable).toBe(true);
    } finally {
      await hh.close();
    }
  });
});
