// ADR-0100 decision 6: the second-person rule for destructive plans holds only while another
// approver exists. The sole owner may approve their own destructive plan; it is flagged.
import type { AuditEntry } from "@infra-plane/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let h: Harness;
let session: { cookie: string; csrf: string };

const call = (method: string, path: string, json?: unknown) =>
  h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${session.cookie}`,
      origin: ORIGIN,
      "x-csrf-token": session.csrf,
      ...(json !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
  });

const snapshot = async (): Promise<void> => {
  const task = await h.hypervisor.createSnapshot(
    { node: "node-b", vmid: 9004 },
    { name: "before", description: "", includeMemory: false },
  );
  for (;;) {
    if ((await h.hypervisor.taskStatus(task)).status !== "running") break;
    await new Promise((r) => setTimeout(r, 5));
  }
};

const proposeRollback = async (): Promise<{ id: string; version: number }> => {
  const res = await call("POST", "/api/plans", {
    action: "snapshot.rollback",
    vmid: 9004,
    params: { name: "before" },
  });
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string; version: number };
};

beforeAll(async () => {
  h = await startHarness({
    configEnv: {
      IP_AUTHZ: "cedar",
      // The owner is one person, bound by subject (authz-group-approver.test.ts covers a group).
      IP_OIDC_OPERATOR_SUBJECTS: "fake-operator",
      IP_OIDC_OPERATOR_GROUP: undefined as unknown as string,
    },
  });
  const cookie = (await signIn(h, "operator@example.internal")).cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  session = { cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
  await snapshot();
});
afterAll(() => h.close());

describe("a destructive plan and no other approver", () => {
  it("lets the sole owner approve their own plan, flagged and audited as a self-approval", async () => {
    const plan = await proposeRollback();
    const detail = (await (await call("GET", `/api/plans/${plan.id}`)).json()) as {
      soleApprover?: boolean;
    };
    expect(detail.soleApprover).toBe(true);
    const res = await call("POST", `/api/plans/${plan.id}/approve`, { planVersion: plan.version });
    expect(res.status).toBe(200);
    const after = (await (await call("GET", `/api/plans/${plan.id}`)).json()) as {
      approval: { selfApproved?: boolean; selfApprovedReason?: string } | null;
      soleApprover?: boolean;
    };
    expect(after.approval).toMatchObject({
      selfApproved: true,
      selfApprovedReason: "no other approver",
    });
    const entries: AuditEntry[] = await h.audits();
    const entry = entries.find((e) => e.tool === "approve" && e.planId === plan.id);
    expect(entry?.args).toMatchObject({ selfApproved: true, reason: "no other approver" });
  });

  it("refuses self-approval once another owner or an operator in scope exists", async () => {
    for (const binding of [
      { principal: { kind: "user", id: "fake-second" }, role: "owner", scope: "all" },
      { principal: { kind: "user", id: "fake-media" }, role: "operator", scope: ["node:node-b"] },
    ]) {
      const added = await call("POST", "/api/authz/bindings", binding);
      expect(added.status).toBeLessThan(300);
      const { id } = (await added.json()) as { id: string };
      const plan = await proposeRollback();
      const detail = (await (await call("GET", `/api/plans/${plan.id}`)).json()) as {
        soleApprover?: boolean;
      };
      expect(detail.soleApprover).toBe(false);
      const res = await call("POST", `/api/plans/${plan.id}/approve`, {
        planVersion: plan.version,
      });
      expect(res.status).toBe(403);
      expect(((await res.json()) as { error: { message: string } }).error.message).toContain(
        "cannot approve",
      );
      expect((await call("DELETE", `/api/authz/bindings/${id}`)).status).toBeLessThan(300);
    }
  });
});
