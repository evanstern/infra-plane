// Spec 040 T004 (AC #2): an approval records where the operator decided. `via` is optional on the
// request, kept on the approval record and in the audit entry's args; absent reads as the plan page.
import type { AuditEntry } from "@infra-plane/core";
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
  approval?: { via?: string } | null;
}
const newPlan = async (op: Op): Promise<PlanBody> =>
  (await (
    await api(op, "POST", "/api/plans", { action: "vm.reboot", vmid: 9001, params: {} })
  ).json()) as PlanBody;
const detail = async (op: Op, id: string) =>
  (await (await api(op, "GET", `/api/plans/${encodeURIComponent(id)}`)).json()) as PlanBody;
const approveEntry = async (planId: string): Promise<AuditEntry | undefined> =>
  (await h.audits()).find((e) => e.planId === planId && e.tool === "approve");

describe("approval via", () => {
  it("a chat approval records via chat on the approval and in the audit entry", async () => {
    const op = await operator();
    const p = await newPlan(op);
    const res = await api(op, "POST", `/api/plans/${encodeURIComponent(p.id)}/approve`, {
      planVersion: p.version,
      via: "chat",
    });
    expect(res.status).toBe(200);
    expect((await detail(op, p.id)).approval?.via).toBe("chat");
    expect((await approveEntry(p.id))?.args).toMatchObject({ planVersion: p.version, via: "chat" });
  });

  it("an approval with no via records none, and its audit args carry no via", async () => {
    const op = await operator();
    const p = await newPlan(op);
    await api(op, "POST", `/api/plans/${encodeURIComponent(p.id)}/approve`, {
      planVersion: p.version,
    });
    expect((await detail(op, p.id)).approval).not.toHaveProperty("via");
    expect((await approveEntry(p.id))?.args).toEqual({ planVersion: p.version });
  });

  it("an unknown via is refused as bad input", async () => {
    const op = await operator();
    const p = await newPlan(op);
    const res = await api(op, "POST", `/api/plans/${encodeURIComponent(p.id)}/approve`, {
      planVersion: p.version,
      via: "email",
    });
    expect(res.status).toBe(400);
  });
});
