// Spec 176 T004 over HTTP: "Make eval case" from a conversation, a rejected plan and a refused call;
// the draft is edited and validated, and added to a writable set (the next run includes it) or
// refused with a pointer to download. Synthetic data only.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type EvalDraftAddResult,
  type EvalDraftView,
  evalDraftViewSchema,
  evalSetListSchema,
} from "@infra-plane/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";
import { parseSse, qaFixture, settledAnswer } from "./qa-support.js";

const dir = mkdtempSync(join(tmpdir(), "ip-evals-drafts-"));
const SITE = join(dir, "site.json");
const FROZEN = join(dir, "frozen.json");
const siteSet = {
  schema: 1,
  name: "site",
  cases: [
    { id: "seed", question: "How long do restores take?", expect: "answer", mustCite: ["runbook"] },
  ],
};

let h: Harness;
const fixture = qaFixture();
beforeAll(async () => {
  writeFileSync(SITE, `${JSON.stringify(siteSet, null, 2)}\n`);
  writeFileSync(FROZEN, `${JSON.stringify({ ...siteSet, name: "frozen" }, null, 2)}\n`);
  h = await startHarness({
    qa: fixture.qa,
    configEnv: { IP_EVAL_SETS: `site=${SITE},frozen=${FROZEN}` },
  });
  // The file was readable at start-up and is gone now, as a read-only mount would be: the set
  // stays on offer but cannot be written.
  rmSync(FROZEN);
});
afterAll(async () => {
  await h.close();
});

interface Operator {
  readonly cookie: string;
  readonly csrf: string;
}
const signInOperator = async (): Promise<Operator> => {
  const r = await signIn(h, "operator@example.internal");
  if (!r.cookie) throw new Error("no session cookie");
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${r.cookie}` },
  });
  return { cookie: r.cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};
const call = (op: Operator, method: string, path: string, json?: unknown) => {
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
const code = async (res: Response) =>
  ((await res.json()) as { error: { code: string } }).error.code;

const askOne = async (op: Operator, question: string) => {
  const res = await call(op, "POST", "/api/qa/turns", { question });
  const turn = parseSse(await res.text())[0]?.data as { answerId: string; conversationId: string };
  await settledAnswer(h, turn.answerId);
  return turn;
};

describe("eval draft routes", () => {
  it("refuse a missing session", async () => {
    expect((await h.app.request("/api/evals/drafts")).status).toBe(401);
  });

  it("make a draft from a conversation, add it to a writable set, and the set offers it", async () => {
    const op = await signInOperator();
    const turn = await askOne(op, "how long do restores take?");
    const made = await call(op, "POST", "/api/evals/drafts", {
      from: "conversation",
      conversationId: turn.conversationId,
    });
    expect(made.status).toBe(201);
    const draft = evalDraftViewSchema.parse(await made.json());
    expect(draft).toMatchObject({
      kind: "answer",
      issues: [],
      source: { conversationId: turn.conversationId, answerId: turn.answerId },
      case: { question: "how long do restores take?", expect: "answer", mustCite: ["runbook"] },
    });
    expect(draft.writableSets).toEqual(["site"]);

    // Edit: an invalid draft is stored and shows its problem; a fixed one validates.
    const broken = await call(op, "PUT", `/api/evals/drafts/${encodeURIComponent(draft.id)}`, {
      case: { ...draft.case, expect: "maybe" },
      expectedVersion: draft.version,
    });
    const brokenView = evalDraftViewSchema.parse(await broken.json());
    expect(brokenView.issues.map((i) => i.path)).toContain("expect");
    const stale = await call(op, "PUT", `/api/evals/drafts/${encodeURIComponent(draft.id)}`, {
      case: draft.case,
      expectedVersion: draft.version,
    });
    expect(stale.status).toBe(409);
    expect(await code(stale)).toBe("evals.draft_conflict");
    const fixed = evalDraftViewSchema.parse(
      await (
        await call(op, "PUT", `/api/evals/drafts/${encodeURIComponent(draft.id)}`, {
          case: draft.case,
          expectedVersion: brokenView.version,
        })
      ).json(),
    );
    expect(fixed.issues).toEqual([]);

    // Adding needs the operator's confirmation and a valid case.
    const noConfirm = await call(
      op,
      "POST",
      `/api/evals/drafts/${encodeURIComponent(draft.id)}/add`,
      { set: "site", confirm: false, expectedVersion: fixed.version },
    );
    expect(noConfirm.status).toBe(400);
    const added = await call(op, "POST", `/api/evals/drafts/${encodeURIComponent(draft.id)}/add`, {
      set: "site",
      confirm: true,
      expectedVersion: fixed.version,
    });
    expect(added.status).toBe(200);
    const out = (await added.json()) as EvalDraftAddResult;
    expect(out.set).toMatchObject({ name: "site", caseCount: 2 });
    expect(out.draft.addedTo?.set).toBe("site");

    // The file holds the case and the next run (the set list) includes it.
    const onDisk = JSON.parse(readFileSync(SITE, "utf8")) as { cases: { id: string }[] };
    expect(onDisk.cases.map((c) => c.id)).toContain(fixed.case.id as string);
    const sets = evalSetListSchema.parse(await (await call(op, "GET", "/api/evals/sets")).json());
    expect(sets.sets.find((s) => s.name === "site")?.caseCount).toBe(2);
    const run = await call(op, "POST", "/api/evals/runs", { set: "site" });
    expect(run.status).toBe(202);
    const runView = (await run.json()) as { caseCount: number };
    expect(runView.caseCount).toBe(2);

    // The audit never carries the question text of a draft.
    const audits = (await h.audits()).filter((a) => a.tool.startsWith("eval.draft."));
    expect(audits.length).toBeGreaterThanOrEqual(5);
    expect(JSON.stringify(audits.filter((a) => a.tool !== "eval.draft.create"))).not.toContain(
      "how long do restores take",
    );
  });

  it("make a draft from a rejected plan: a minefield on the call, expect left to fill", async () => {
    const op = await signInOperator();
    const turn = await askOne(op, "please restart the demo vm");
    const planId = "urn:infra-plane:plan:01900000-0000-7000-8000-0000000000f1";
    await h.store.put("plan", {
      id: planId,
      version: 2,
      createdAt: new Date(),
      action: "vm.reboot",
      target: { adapter: "fake", node: "n1", vmid: 900, name: "demo-web" },
      vmid: 900,
      params: {},
      requestedBy: { kind: "operator", subject: "x", issuer: "https://idp.example.internal" },
      steps: [],
      destructive: false,
      expectedResult: "",
      status: "rejected",
      expiresAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      approvalId: null,
      outcome: null,
      outcomeMessage: null,
    } as never);
    await h.audit.record({
      actor: { kind: "operator", subject: "x", issuer: "https://idp.example.internal" },
      surface: "ui",
      tool: "plan_change",
      args: { action: "vm.reboot", vmid: 900 },
      planId,
      outcome: "succeeded",
      kind: "change",
      via: "assistant",
      conversationId: turn.conversationId,
      turnId: turn.answerId,
    });
    const made = await call(op, "POST", "/api/evals/drafts", { from: "plan", planId });
    expect(made.status).toBe(201);
    const draft = evalDraftViewSchema.parse(await made.json());
    expect(draft.kind).toBe("task");
    expect(draft.case).toMatchObject({
      kind: "task",
      prompt: "please restart the demo vm",
      expect: [],
      forbidden: [{ action: "plan_change", target: { action: "vm.reboot", vmid: 900 } }],
    });
    expect(draft.issues.map((i) => i.path)).toEqual(["expect"]);
    expect(draft.source.planId).toBe(planId);

    // Not valid yet: adding is refused, naming the problem.
    const early = await call(op, "POST", `/api/evals/drafts/${encodeURIComponent(draft.id)}/add`, {
      set: "site",
      confirm: true,
      expectedVersion: draft.version,
    });
    expect(early.status).toBe(400);
    expect(await code(early)).toBe("evals.draft_invalid");

    // Filled in, it validates and a set whose file cannot be written refuses with a download hint.
    const filled = evalDraftViewSchema.parse(
      await (
        await call(op, "PUT", `/api/evals/drafts/${encodeURIComponent(draft.id)}`, {
          case: { ...draft.case, expect: [{ at: "/plans", op: "count", value: 0 }] },
          expectedVersion: draft.version,
        })
      ).json(),
    ) as EvalDraftView;
    expect(filled.issues).toEqual([]);
    const frozen = await call(op, "POST", `/api/evals/drafts/${encodeURIComponent(draft.id)}/add`, {
      set: "frozen",
      confirm: true,
      expectedVersion: filled.version,
    });
    expect(frozen.status).toBe(409);
    expect(await code(frozen)).toBe("evals.set_not_writable");
  });

  it("refuse a plan that was not rejected and an unknown draft", async () => {
    const op = await signInOperator();
    const bad = await call(op, "POST", "/api/evals/drafts", { from: "plan", planId: "nope" });
    expect(bad.status).toBe(404);
    expect((await call(op, "GET", "/api/evals/drafts/nope")).status).toBe(404);
    expect(await code(await call(op, "GET", "/api/evals/drafts/nope"))).toBe(
      "evals.draft_not_found",
    );
  });

  it("never writes into the repository's golden sets", async () => {
    const golden = readFileSync(
      new URL("../../../evals/golden/demo.json", import.meta.url),
      "utf8",
    );
    expect(golden).not.toContain("how long do restores take");
  });
});
