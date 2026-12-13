// Spec 123 T006 (I7): an approval is bound to what was shown. The plan page reads the raw change
// from the stored plan, and an approve that carries a version other than the stored plan's is
// refused as stale (409 stale-version), on the plan page and from chat alike. The plan changes only
// by a new version, so the version is the digest of what the approver saw.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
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

const api = (op: Op, method: string, path: string, body?: unknown) =>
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

interface PlanBody {
  id: string;
  version: number;
  status: string;
  rawChange?: { action: string; params: Record<string, unknown>; steps: unknown[] };
}
const newPlan = async (op: Op): Promise<PlanBody> =>
  (await (
    await api(op, "POST", "/api/plans", {
      action: "snapshot.create",
      vmid: 9001,
      params: { name: "before-change", description: "written by the proposer" },
    })
  ).json()) as PlanBody;
const detail = async (op: Op, id: string) =>
  (await (await api(op, "GET", `/api/plans/${encodeURIComponent(id)}`)).json()) as PlanBody;
const approve = (op: Op, id: string, body: unknown) =>
  api(op, "POST", `/api/plans/${encodeURIComponent(id)}/approve`, body);

describe("the plan page shows the stored change", () => {
  it("serves the raw change from the stored plan: action, parameters and steps", async () => {
    const op = await operator();
    const p = await newPlan(op);
    const d = await detail(op, p.id);
    expect(d.rawChange?.action).toBe("snapshot.create");
    expect(d.rawChange?.params).toMatchObject({
      name: "before-change",
      description: "written by the proposer",
    });
    expect(d.rawChange?.steps.length).toBeGreaterThan(0);
    // The raw change is a function of the stored plan alone: reading again gives the same.
    expect((await detail(op, p.id)).rawChange).toEqual(d.rawChange);
  });
});

describe("approval is bound to the version shown", () => {
  it("refuses a version other than the stored one, on the plan page and from chat", async () => {
    const op = await operator();
    const p = await newPlan(op);
    for (const via of [undefined, "chat"]) {
      const res = await approve(op, p.id, {
        planVersion: p.version + 1,
        ...(via ? { via } : {}),
      });
      expect(res.status).toBe(409);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("stale-version");
    }
    expect((await detail(op, p.id)).status).toBe("pending");
    const ok = await approve(op, p.id, { planVersion: p.version });
    expect(ok.status).toBe(200);
    expect((await detail(op, p.id)).status).toBe("approved");
  });

  it("refuses an approve that names no version", async () => {
    const op = await operator();
    const p = await newPlan(op);
    expect((await approve(op, p.id, {})).status).toBe(400);
    expect((await detail(op, p.id)).status).toBe("pending");
  });

  it("refuses the version that was shown once the plan has moved on", async () => {
    const op = await operator();
    const p = await newPlan(op);
    expect((await approve(op, p.id, { planVersion: p.version })).status).toBe(200);
    // The plan is now at a newer version; the old one is not an approval of what is stored.
    const again = await approve(op, p.id, { planVersion: p.version });
    expect(again.status).toBe(409);
  });
});
