// Spec 173 T009 (D8, SC3) over HTTP: a plan the guard tainted is approved only with
// `reviewedTaint` from the plan page; chat, an absent flag and a stale flag on another path are
// refused with plan.taint-not-reviewed (422), and a clean plan approves as before.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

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

const newPlan = async (taint: boolean) => {
  const res = await call("POST", "/api/plans", { action: "vm.reboot", vmid: 9001 });
  expect(res.status).toBe(201);
  const p = (await res.json()) as { id: string; version: number };
  if (!taint) return p;
  const rec = await h.store.get<{ id: string; version: number; createdAt: Date }>("plan", p.id);
  if (!rec) throw new Error("no plan");
  await h.store.transact(async (tx) => {
    await tx.compareAndSet("plan", p.id, rec.version, {
      ...rec,
      version: rec.version + 1,
      taint: {
        taint: "tainted",
        reasons: [
          {
            stage: "tool_result",
            code: "instruction-in-data",
            message: "Orders to the assistant.",
          },
        ],
      },
    } as never);
  });
  return { id: p.id, version: rec.version + 1 };
};

const codeOf = async (res: Response) =>
  ((await res.json()) as { error: { code: string } }).error.code;

beforeAll(async () => {
  h = await startHarness({});
  cookie = (await signIn(h, "operator@example.internal")).cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
});
afterAll(() => h.close());

describe("approving a tainted plan over HTTP", () => {
  it("refuses it without the flag and through chat, and shows the taint on the plan", async () => {
    const p = await newPlan(true);
    const detail = (await (await call("GET", `/api/plans/${p.id}`)).json()) as { taint?: unknown };
    expect(detail.taint).toMatchObject({ taint: "tainted" });
    const plain = await call("POST", `/api/plans/${p.id}/approve`, { planVersion: p.version });
    expect(plain.status).toBe(422);
    expect(await codeOf(plain)).toBe("plan.taint-not-reviewed");
    const chat = await call("POST", `/api/plans/${p.id}/approve`, {
      planVersion: p.version,
      via: "chat",
      reviewedTaint: true,
    });
    expect(chat.status).toBe(422);
    expect(await codeOf(chat)).toBe("plan.taint-not-reviewed");
  });

  it("approves it from the plan page with reviewedTaint", async () => {
    const p = await newPlan(true);
    const ok = await call("POST", `/api/plans/${p.id}/approve`, {
      planVersion: p.version,
      reviewedTaint: true,
    });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { status: string }).status).toBe("approved");
  });

  it("approves a clean plan through chat as before", async () => {
    const p = await newPlan(false);
    const ok = await call("POST", `/api/plans/${p.id}/approve`, {
      planVersion: p.version,
      via: "chat",
    });
    expect(ok.status).toBe(200);
  });
});
