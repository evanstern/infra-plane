// Spec 040 T007: POST /api/qa/answers/:id/confirmations/:cid/{confirm,cancel,undo} and the plan
// detail's raw change. The record operations are test-only; the production registry holds none.
import {
  type AnswerRecord,
  createRegistry,
  defineOperation,
  newId,
  operationRegistry,
} from "@infra-plane/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";
import { parseSse, qaFixture, settledAnswer } from "./qa-support.js";

const stored = new Set<string>();
const snooze = defineOperation({
  id: "test_snooze",
  description: "Snoozes test records.",
  input: z.object({ ids: z.array(z.string()) }),
  effect: "record",
  preview: async (_c, a) => ({
    summary: `Snooze ${a.ids.length} records?`,
    reasonRequired: true,
    records: a.ids.map((id) => ({ kind: "test-record", id, label: id })),
  }),
  inverse: { operation: "test_unsnooze", input: (a) => ({ ids: a.ids }) },
  run: async (_c, a) => {
    for (const id of a.ids) stored.add(id);
    return {};
  },
});
const unsnooze = defineOperation({
  id: "test_unsnooze",
  description: "Undoes test_snooze.",
  input: z.object({ ids: z.array(z.string()) }),
  effect: "record",
  run: async (_c, a) => {
    for (const id of a.ids) stored.delete(id);
    return {};
  },
});

let h: Harness;
const fixture = qaFixture();
beforeAll(async () => {
  h = await startHarness({
    qa: fixture.qa,
    recordRegistry: createRegistry([...operationRegistry.list, snooze, unsnooze]),
  });
});
afterAll(async () => {
  await h.close();
});

const operator = async () => {
  const r = await signIn(h, "operator@example.internal");
  if (!r.cookie) throw new Error("no session cookie");
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${r.cookie}` },
  });
  return { cookie: r.cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};
type Op = Awaited<ReturnType<typeof operator>>;
const post = (op: Op | null, path: string, body?: unknown) =>
  h.app.request(path, {
    method: "POST",
    headers: {
      ...(op ? { cookie: `ip_session=${op.cookie}`, "x-csrf-token": op.csrf } : {}),
      origin: ORIGIN,
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

/** An answer of `op` that carries a pending confirmation of test_snooze. */
const pending = async (op: Op, over: { expiresAt?: string; someoneElses?: boolean } = {}) => {
  const res = await post(op, "/api/qa/turns", { question: "how long do restores take?" });
  const turn = parseSse(await res.text())[0]?.data;
  const mine = await settledAnswer(h, turn.answerId);
  const id = newId("answer");
  const cid = newId("confirmation");
  const now = new Date();
  await h.store.put<AnswerRecord>("answer", {
    ...mine,
    id,
    version: 1,
    ...(over.someoneElses ? { actorKey: "operator:someone-else" } : {}),
    confirmation: {
      id: cid,
      callId: "call-1",
      operation: "test_snooze",
      input: { ids: ["a1", "a2"] },
      summary: "Snooze 2 records?",
      records: [
        { kind: "test-record", id: "a1", label: "a1" },
        { kind: "test-record", id: "a2", label: "a2" },
      ],
      reasonRequired: true,
      state: "pending",
      requestedAt: now.toISOString(),
      expiresAt: over.expiresAt ?? new Date(now.getTime() + 15 * 60_000).toISOString(),
      reason: null,
      settledAt: null,
    },
  });
  const base = `/api/qa/answers/${encodeURIComponent(id)}/confirmations/${encodeURIComponent(cid)}`;
  return { id, cid, base };
};
const audits = async (tool: string) => (await h.audits()).filter((a) => a.tool === tool);

describe("confirm", () => {
  it("writes once with the reason, audits it, and offers Undo; a second confirm is 409", async () => {
    const op = await operator();
    const p = await pending(op);
    const missing = await post(op, `${p.base}/confirm`, {});
    expect(missing.status).toBe(400);
    expect(stored.size).toBe(0);
    const res = await post(op, `${p.base}/confirm`, { reason: "noisy alerts" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      state: "confirmed",
      reason: "noisy alerts",
      canUndo: true,
    });
    expect([...stored].sort()).toEqual(["a1", "a2"]);
    const writes = await audits("test_snooze");
    expect(writes.at(-1)).toMatchObject({ outcome: "succeeded", reason: "noisy alerts" });
    expect((await audits("qa.confirm")).map((a) => a.outcome)).toEqual(["refused", "succeeded"]);
    const again = await post(op, `${p.base}/confirm`, { reason: "x" });
    expect(again.status).toBe(409);
    expect(((await again.json()) as { error: { code: string } }).error.code).toBe("not-pending");
  });

  it("undo runs the inverse", async () => {
    const op = await operator();
    const p = await pending(op);
    await post(op, `${p.base}/confirm`, { reason: "r" });
    const res = await post(op, `${p.base}/undo`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ state: "undone", canUndo: false });
    expect(stored.size).toBe(0);
  });
});

describe("cancel", () => {
  it("writes nothing", async () => {
    stored.clear();
    const op = await operator();
    const p = await pending(op);
    const res = await post(op, `${p.base}/cancel`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ state: "cancelled" });
    expect(stored.size).toBe(0);
    expect((await audits("qa.cancel_confirmation")).at(-1)?.outcome).toBe("succeeded");
  });
});

describe("refusals", () => {
  it("an expired confirmation is 409 expired", async () => {
    const op = await operator();
    const p = await pending(op, { expiresAt: new Date(Date.now() - 1000).toISOString() });
    const res = await post(op, `${p.base}/confirm`, { reason: "r" });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("expired");
  });

  it("another operator is 403, an unknown confirmation 404, no session 401, no CSRF 403", async () => {
    const op = await operator();
    const p = await pending(op);
    const theirs = await pending(op, { someoneElses: true });
    expect((await post(op, `${theirs.base}/cancel`)).status).toBe(403);
    const ghost = `/api/qa/answers/${encodeURIComponent(p.id)}/confirmations/nope/cancel`;
    expect((await post(op, ghost)).status).toBe(404);
    expect((await post(null, `${p.base}/cancel`)).status).toBe(401);
    const noCsrf = await h.app.request(`${p.base}/cancel`, {
      method: "POST",
      headers: { cookie: `ip_session=${op.cookie}`, origin: ORIGIN },
    });
    expect(noCsrf.status).toBe(403);
    // Still pending after every refusal.
    expect((await post(op, `${p.base}/cancel`)).status).toBe(200);
  });
});

describe("the plan detail", () => {
  it("fills rawChange from the plan", async () => {
    const op = await operator();
    const created = await post(op, "/api/plans", { action: "vm.reboot", vmid: 9001, params: {} });
    const plan = (await created.json()) as { id: string };
    const res = await h.app.request(`/api/plans/${encodeURIComponent(plan.id)}`, {
      headers: { cookie: `ip_session=${op.cookie}` },
    });
    const body = (await res.json()) as { rawChange?: { action: string; steps: unknown[] } };
    expect(body.rawChange?.action).toBe("vm.reboot");
    expect(body.rawChange?.steps.length).toBeGreaterThan(0);
  });
});
