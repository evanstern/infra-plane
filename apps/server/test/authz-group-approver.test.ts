// The sole-approver rule (ADR-0100 decision 6) when access is granted by a group, as in a
// deployment that seeds its owners from IP_OIDC_OPERATOR_GROUP: a group counts only through its
// members who have signed in, never as an approver of its own.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let h: Harness;
const sessions: Record<string, { cookie: string; csrf: string }> = {};

const open = async (user: string): Promise<void> => {
  const cookie = (await signIn(h, `${user}@example.internal`)).cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  sessions[user] = { cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};

const as = (user: string, method: string, path: string, json?: unknown) => {
  const s = sessions[user];
  return h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${s?.cookie}`,
      origin: ORIGIN,
      "x-csrf-token": s?.csrf ?? "",
      ...(json !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
  });
};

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

const proposeRollback = async (): Promise<string> => {
  const res = await as("operator", "POST", "/api/plans", {
    action: "snapshot.rollback",
    vmid: 9004,
    params: { name: "before" },
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
};

const soleApprover = async (planId: string): Promise<boolean | undefined> =>
  (
    (await (await as("operator", "GET", `/api/plans/${planId}`)).json()) as {
      soleApprover?: boolean;
    }
  ).soleApprover;

beforeAll(async () => {
  // The harness's defaults: the owner is seeded from the operator group, not by subject.
  h = await startHarness({ configEnv: { IP_AUTHZ: "cedar" } });
  await open("operator");
  await snapshot();
});
afterAll(() => h.close());

describe("owners seeded from a group", () => {
  it("the group's only signed-in member is the sole approver of their own destructive plan", async () => {
    const planId = await proposeRollback();
    expect(await soleApprover(planId)).toBe(true);
  });

  it("another signed-in member of an approving group is another approver", async () => {
    const bind = await as("operator", "POST", "/api/authz/bindings", {
      principal: { kind: "group", id: "other-group" },
      role: "operator",
      scope: "all",
    });
    expect(bind.status).toBe(201);
    // A group binding alone is not a person: still no other approver.
    const before = await proposeRollback();
    expect(await soleApprover(before)).toBe(true);
    // Once a member of that group has signed in, they can approve instead.
    await open("outsider");
    const after = await proposeRollback();
    expect(await soleApprover(after)).toBe(false);
  });
});
