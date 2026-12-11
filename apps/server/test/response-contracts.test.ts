// FR-009 / FR-011: every API success body and every Q&A stream chunk the server sends parses with
// its contract schema. The schemas are what the web client validates with, so a schema stricter
// than the server's real output would break the running UI.
import {
  agentKeyListSchema,
  auditPageSchema,
  backupStateSchema,
  conversationPageSchema,
  conversationViewSchema,
  createdAgentKeySchema,
  freshnessResponseSchema,
  inventorySchema,
  planDetailSchema,
  planPageSchema,
  planSchema,
  qaStreamChunkSchema,
  restoreProofSchema,
  revokedAgentKeySchema,
  snapshotListSchema,
  subjectDetailSchema,
  verifyResultSchema,
} from "@infra-plane/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";
import { parseChunks, parseSse, qaFixture, settledAnswer } from "./qa-support.js";

let h: Harness;
let cookie: string;
let csrf: string;

beforeAll(async () => {
  h = await startHarness({ qa: qaFixture().qa });
  const r = await signIn(h, "operator@example.internal");
  if (!r.cookie) throw new Error("no session cookie");
  cookie = r.cookie;
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  csrf = ((await ctx.json().then(loose)) as { csrfToken: string }).csrfToken;
});
afterAll(async () => {
  await h.close();
});

const api = (method: string, path: string, body?: unknown) =>
  h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${cookie}`,
      origin: ORIGIN,
      "x-csrf-token": csrf,
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const enc = encodeURIComponent;
// biome-ignore lint/suspicious/noExplicitAny: the bodies are checked by the schemas, not by types
const loose = (v: unknown): any => v;

/** Parses with the schema and reports the issues on failure, so a mismatch names its field. */
const expectParses = (
  schema: { safeParse(v: unknown): { success: boolean; error?: { issues: unknown } } },
  value: unknown,
) => {
  const r = schema.safeParse(value);
  expect(r.success ? "ok" : JSON.stringify(r.error?.issues)).toBe("ok");
};

describe("success bodies parse with their contract schema", () => {
  it("agent keys: list, create, revoke", async () => {
    const created = await api("POST", "/api/agent-keys", { name: "contract-test" });
    expect(created.status).toBe(201);
    const body = await created.json().then(loose);
    expectParses(createdAgentKeySchema, body);
    expectParses(
      agentKeyListSchema,
      await (await api("GET", "/api/agent-keys")).json().then(loose),
    );
    const revoked = await api("POST", `/api/agent-keys/${enc(body.key.id)}/revoke`);
    expectParses(revokedAgentKeySchema, await revoked.json().then(loose));
  });

  it("inventory", async () => {
    const res = await api("GET", "/api/inventory");
    expect(res.status).toBe(200);
    const body = await res.json().then(loose);
    expect(body.vms.length).toBeGreaterThan(0);
    expectParses(inventorySchema, body);
  });

  it("backups: state, subject detail, a recorded proof, and a vm.backup plan", async () => {
    const state = await api("GET", "/api/backups");
    expect(state.status).toBe(200);
    const stateBody = await state.json().then(loose);
    expect(stateBody.subjects.length).toBeGreaterThan(0);
    expectParses(backupStateSchema, stateBody);

    const detailRes = await api("GET", `/api/backups/subjects/${enc("vm:9001")}`);
    expect(detailRes.status).toBe(200);
    const detail = await detailRes.json().then(loose);
    expectParses(subjectDetailSchema, detail);

    const ok = detail.recent.find((b: { outcome: string }) => b.outcome === "ok");
    const proofRes = await api("POST", `/api/backups/subjects/${enc("vm:9001")}/proofs`, {
      backupSourceName: ok.sourceName,
      backupId: ok.id,
      performedAt: new Date(Date.now() - 1000).toISOString(),
      restoredTo: "scratch-vm",
      checks: "boots, data present",
      outcome: "passed",
      evidence: "",
    });
    expect(proofRes.status).toBe(201);
    expectParses(restoreProofSchema, await proofRes.json().then(loose));
    const after = await (await api("GET", `/api/backups/subjects/${enc("vm:9001")}`))
      .json()
      .then(loose);
    expect(after.proofs).toHaveLength(1);
    expectParses(subjectDetailSchema, after);
    expectParses(backupStateSchema, await (await api("GET", "/api/backups")).json().then(loose));

    // "Back up now": a vm.backup plan through the existing plans route.
    const created = await api("POST", "/api/plans", { action: "vm.backup", vmid: 9001 });
    expect(created.status).toBe(201);
    const plan = await created.json().then(loose);
    expectParses(planSchema, plan);
    expect(plan.action).toBe("vm.backup");
    const approved = await api("POST", `/api/plans/${enc(plan.id)}/approve`, {
      planVersion: plan.version,
    });
    expectParses(planSchema, await approved.json().then(loose));
    const applied = await api("POST", `/api/plans/${enc(plan.id)}/apply`, {});
    expect(applied.status).toBe(200);
    expectParses(planSchema, await applied.json().then(loose));
    expectParses(
      planDetailSchema,
      await (await api("GET", `/api/plans/${enc(plan.id)}`)).json().then(loose),
    );
  });

  it("plans: create, list, detail (pending and applied), approve, reject, apply", async () => {
    const created = await api("POST", "/api/plans", { action: "vm.start", vmid: 9004 });
    expect(created.status).toBe(201);
    const plan = await created.json().then(loose);
    expectParses(planSchema, plan);

    const rejectedSource = await (
      await api("POST", "/api/plans", { action: "vm.reboot", vmid: 9002 })
    )
      .json()
      .then(loose);
    const rejected = await api("POST", `/api/plans/${enc(rejectedSource.id)}/reject`, {
      planVersion: rejectedSource.version,
    });
    expectParses(planSchema, await rejected.json().then(loose));

    expectParses(planPageSchema, await (await api("GET", "/api/plans")).json().then(loose));
    expectParses(
      planDetailSchema,
      await (await api("GET", `/api/plans/${enc(plan.id)}`)).json().then(loose),
    );

    const approved = await api("POST", `/api/plans/${enc(plan.id)}/approve`, {
      planVersion: plan.version,
    });
    expectParses(planSchema, await approved.json().then(loose));
    const applied = await api("POST", `/api/plans/${enc(plan.id)}/apply`, {});
    expect(applied.status).toBe(200);
    expectParses(planSchema, await applied.json().then(loose));
    const detail = await (await api("GET", `/api/plans/${enc(plan.id)}`)).json().then(loose);
    expect(detail.approval).not.toBeNull();
    expect(detail.trail.length).toBeGreaterThan(0);
    expectParses(planDetailSchema, detail);
  });

  it("snapshots, after one is made through the gate", async () => {
    const made = await (
      await api("POST", "/api/plans", {
        action: "snapshot.create",
        vmid: 9004,
        params: { name: "contract-snap", includeMemory: false },
      })
    )
      .json()
      .then(loose);
    await api("POST", `/api/plans/${enc(made.id)}/approve`, { planVersion: made.version });
    await api("POST", `/api/plans/${enc(made.id)}/apply`, {});
    const res = await api("GET", "/api/vms/9004/snapshots");
    expect(res.status).toBe(200);
    const body = await res.json().then(loose);
    expect(body.snapshots.length).toBeGreaterThan(0);
    expectParses(snapshotListSchema, body);
  });

  it("audit: query and verify", async () => {
    const res = await api("GET", "/api/audit");
    expect(res.status).toBe(200);
    const body = await res.json().then(loose);
    expect(body.entries.length).toBeGreaterThan(0);
    expectParses(auditPageSchema, body);
    expectParses(
      verifyResultSchema,
      await (await api("POST", "/api/audit/verify")).json().then(loose),
    );
  });

  it("Q&A: every stream event, conversations, one conversation, freshness", async () => {
    const res = await api("POST", "/api/qa/turns", { question: "how long do restores take?" });
    expect(res.status).toBe(200);
    const text = await res.text();
    const chunks = parseChunks(text);
    const seen = new Set<string>();
    for (const c of chunks) {
      seen.add(c.type);
      expectParses(qaStreamChunkSchema, c);
    }
    expect([...seen]).toEqual(
      expect.arrayContaining(["start", "data-sources", "data-sentence", "finish"]),
    );
    // A late verdict re-sends its sentence: some sentence id arrives twice.
    const ids = chunks.flatMap((c) => (c.type === "data-sentence" ? [c.id] : []));
    expect(new Set(ids).size).toBeLessThan(ids.length);
    const turn = parseSse(text)[0]?.data;
    await settledAnswer(h, turn.answerId);

    expectParses(
      freshnessResponseSchema,
      await (await api("GET", `/api/qa/answers/${enc(turn.answerId)}/freshness`))
        .json()
        .then(loose),
    );
    const list = await (await api("GET", "/api/qa/conversations")).json().then(loose);
    expectParses(conversationPageSchema, list);
    const conv = await (await api("GET", `/api/qa/conversations/${enc(turn.conversationId)}`))
      .json()
      .then(loose);
    expectParses(conversationViewSchema, conv);
  });

  it("Q&A: the abstain chunk parses", async () => {
    const res = await api("POST", "/api/qa/turns", {
      question: "zzzz nothing matches this at all",
    });
    const chunks = parseChunks(await res.text());
    for (const c of chunks) expectParses(qaStreamChunkSchema, c);
    expect(chunks.map((c) => c.type)).toContain("data-abstain");
  });
});
