// Spec 176 T005 over HTTP (SC3): a comparison over two models for the answer role produces two
// runs that share a matrixId, one at a time, with the role setting untouched afterwards.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type EvalMatrixView,
  evalMatrixListSchema,
  evalMatrixViewSchema,
  modelListSchema,
} from "@infra-plane/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const dir = mkdtempSync(join(tmpdir(), "evals-matrix-"));
const llmFile = join(dir, "llm.yaml");
writeFileSync(
  llmFile,
  `providers:
  local-fake:
    adapter: fake
    url: http://127.0.0.1:11434/v1
roles:
  answer: { provider: local-fake, model: demo-small }
  judge: { provider: local-fake, model: demo-judge }
`,
);
const setFile = join(dir, "mini.json");
writeFileSync(
  setFile,
  JSON.stringify({
    schema: 1,
    name: "mini",
    cases: [
      {
        id: "backup-runbook-location",
        question: "Where is the backup runbook?",
        expect: "answer",
        mustCite: ["runbook"],
        mustContain: ["runbooks/demo-web.md"],
      },
    ],
  }),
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
const code = async (res: Response) =>
  ((await res.json()) as { error: { code: string } }).error.code;

beforeAll(async () => {
  h = await startHarness({
    configEnv: { IP_LLM_FILE: llmFile, IP_FAKE_SOURCE: "true", IP_EVAL_SETS: `mini=${setFile}` },
  });
  cookie = (await signIn(h, "operator@example.internal")).cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
});
afterAll(async () => {
  await h.close();
});

const roles = async () =>
  modelListSchema.parse(await (await call("GET", "/api/models")).json()).roles;

describe("/api/evals/matrices", () => {
  it("refuses a missing session", async () => {
    expect((await h.app.request("/api/evals/matrices")).status).toBe(401);
  });

  it("compares two models for the answer role: two runs, one matrixId, the role unchanged", async () => {
    const before = await roles();
    const res = await call("POST", "/api/evals/matrices", {
      set: "mini",
      role: "answer",
      models: [
        { provider: "local-fake", model: "demo-small" },
        { provider: "local-fake", model: "demo-large" },
      ],
    });
    expect(res.status).toBe(202);
    let view = evalMatrixViewSchema.parse(await res.json());
    expect(view.state).toBe("running");
    expect(view.configured).toEqual({ provider: "local-fake", model: "demo-small" });

    // A manual run is held out while the comparison goes.
    const manual = await call("POST", "/api/evals/runs", { set: "mini" });
    expect(manual.status).toBe(422);
    expect(await code(manual)).toBe("precheck-failed");

    for (let i = 0; i < 300 && view.state === "running"; i++) {
      await new Promise((r) => setTimeout(r, 100));
      view = evalMatrixViewSchema.parse(
        await (
          await call("GET", `/api/evals/matrices/${encodeURIComponent(view.matrixId)}`)
        ).json(),
      );
    }
    expect(view.state).toBe("finished");
    expect(view.entries.map((e) => e.model)).toEqual(["demo-small", "demo-large"]);
    const runs = view.entries.map((e) => e.run);
    expect(runs.every((r) => r?.state === "finished")).toBe(true);
    expect(new Set(runs.map((r) => r?.matrixId))).toEqual(new Set([view.matrixId]));
    expect(runs.map((r) => r?.override)).toEqual([
      { role: "answer", provider: "local-fake", model: "demo-small" },
      { role: "answer", provider: "local-fake", model: "demo-large" },
    ]);
    expect(runs.every((r) => r?.totals?.passed === 1)).toBe(true);

    // The runs are ordinary eval runs in the list, tagged; the role setting did not move.
    const list = (await (await call("GET", "/api/evals/runs?set=mini")).json()) as {
      runs: { matrixId: string | null }[];
    };
    expect(list.runs.filter((r) => r.matrixId === view.matrixId)).toHaveLength(2);
    expect(await roles()).toEqual(before);
    const all = evalMatrixListSchema.parse(await (await call("GET", "/api/evals/matrices")).json());
    expect(all.matrices.map((m) => m.matrixId)).toContain(view.matrixId);

    // Each call is audited once, and a finished comparison cannot be cancelled.
    const cancel = await call(
      "POST",
      `/api/evals/matrices/${encodeURIComponent(view.matrixId)}/cancel`,
    );
    expect(await code(cancel)).toBe("precheck-failed");
    const tools = (await h.audits()).map((e) => `${e.tool}:${e.outcome}`);
    expect(tools.filter((t) => t === "eval.matrix.start:succeeded")).toHaveLength(1);
    expect(tools).toContain("eval.matrix.cancel:refused");
  }, 60_000);

  it("a judge comparison carries the judge's rates on each run", async () => {
    const res = await call("POST", "/api/evals/matrices", {
      set: "mini",
      role: "judge",
      models: [
        { provider: "local-fake", model: "demo-judge" },
        { provider: "local-fake", model: "demo-judge-2" },
      ],
    });
    expect(res.status).toBe(202);
    let view: EvalMatrixView = evalMatrixViewSchema.parse(await res.json());
    for (let i = 0; i < 600 && view.state === "running"; i++) {
      await new Promise((r) => setTimeout(r, 100));
      view = evalMatrixViewSchema.parse(
        await (
          await call("GET", `/api/evals/matrices/${encodeURIComponent(view.matrixId)}`)
        ).json(),
      );
    }
    expect(view.state).toBe("finished");
    for (const e of view.entries) {
      expect(e.run?.judgeCheck?.tpr.total).toBeGreaterThanOrEqual(40);
      expect(e.run?.judgeCheck?.tnr.total).toBeGreaterThanOrEqual(40);
    }
  }, 120_000);

  it("refuses an unknown set, an unknown provider and a single model", async () => {
    const ok = {
      set: "mini",
      role: "answer",
      models: [
        { provider: "local-fake", model: "a" },
        { provider: "local-fake", model: "b" },
      ],
    };
    expect((await call("POST", "/api/evals/matrices", { ...ok, set: "nope" })).status).toBe(404);
    const ghost = await call("POST", "/api/evals/matrices", {
      ...ok,
      models: [{ provider: "ghost", model: "a" }, ok.models[1]],
    });
    expect(ghost.status).toBe(400);
    expect(await code(ghost)).toBe("evals.matrix_invalid");
    const one = await call("POST", "/api/evals/matrices", { ...ok, models: [ok.models[0]] });
    expect(one.status).toBe(400);
    expect(await code(one)).toBe("bad-input");
    expect((await call("GET", "/api/evals/matrices/nope")).status).toBe(404);
  });
});
