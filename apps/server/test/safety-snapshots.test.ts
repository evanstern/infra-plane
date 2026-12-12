// Spec 050 T001: the safety snapshot configuration (IP_SAFETY_SNAPSHOT_KEEP and
// IP_SAFETY_SNAPSHOT_MAX_AGE_DAYS), and the guard's pieces over the app with the fake hypervisor:
// a snapshot delete from plan to gone (SC-001), the safety fields on GET /api/vms/:vmid/snapshots,
// and the snapshots.propose-cleanup job kind in the scheduler's registry.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const base: Env = {
  IP_PUBLIC_URL: "http://localhost:8080",
  IP_DATABASE_URL: "postgres://ip:ip-db-pass@db.example.internal/ip",
  IP_SESSION_SECRET: "s3cr3t-value-that-is-long-enough-123456",
  IP_OIDC_ISSUER: "https://id.example.internal",
  IP_OIDC_CLIENT_ID: "infra-plane",
  IP_OIDC_CLIENT_SECRET: "client-secret-value",
  IP_OIDC_OPERATOR_GROUP: "ops",
  IP_HYPERVISOR: "fake",
};

const problemsOf = (env: Env): string => {
  try {
    loadConfig(env);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

describe("safety snapshot configuration", () => {
  it("defaults to keeping 3 for 30 days", () => {
    expect(loadConfig(base).safetySnapshots).toEqual({ keep: 3, maxAgeDays: 30 });
  });

  it("reads both values", () => {
    const c = loadConfig({
      ...base,
      IP_SAFETY_SNAPSHOT_KEEP: "10",
      IP_SAFETY_SNAPSHOT_MAX_AGE_DAYS: "90",
    });
    expect(c.safetySnapshots).toEqual({ keep: 10, maxAgeDays: 90 });
  });

  it("accepts the bounds", () => {
    expect(
      loadConfig({ ...base, IP_SAFETY_SNAPSHOT_KEEP: "1", IP_SAFETY_SNAPSHOT_MAX_AGE_DAYS: "1" })
        .safetySnapshots,
    ).toEqual({ keep: 1, maxAgeDays: 1 });
    expect(
      loadConfig({
        ...base,
        IP_SAFETY_SNAPSHOT_KEEP: "50",
        IP_SAFETY_SNAPSHOT_MAX_AGE_DAYS: "3650",
      }).safetySnapshots,
    ).toEqual({ keep: 50, maxAgeDays: 3650 });
  });

  it.each(["0", "51", "2.5", "many", "-1"])("rejects IP_SAFETY_SNAPSHOT_KEEP=%s", (v) => {
    expect(problemsOf({ ...base, IP_SAFETY_SNAPSHOT_KEEP: v })).toContain(
      "IP_SAFETY_SNAPSHOT_KEEP: must be a whole number from 1 to 50",
    );
  });

  it.each(["0", "3651", "1.5", "soon"])("rejects IP_SAFETY_SNAPSHOT_MAX_AGE_DAYS=%s", (v) => {
    expect(problemsOf({ ...base, IP_SAFETY_SNAPSHOT_MAX_AGE_DAYS: v })).toContain(
      "IP_SAFETY_SNAPSHOT_MAX_AGE_DAYS: must be a whole number from 1 to 3650",
    );
  });
});

let h: Harness;
let cookie = "";
let csrf = "";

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

interface PlanBody {
  id: string;
  version: number;
  status: string;
  outcome: string | null;
  destructive: boolean;
  steps: { kind: string; status: string }[];
}

const settle = async (id: string): Promise<PlanBody> => {
  for (let i = 0; i < 400; i++) {
    const body = (await (
      await api("GET", `/api/plans/${encodeURIComponent(id)}`)
    ).json()) as PlanBody;
    if (body.status === "applied") return body;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("plan did not finish");
};

const take = async (vmid: number, name: string, description = "") => {
  const ref = (await h.hypervisor.listVms()).find((v) => v.ref.vmid === vmid)?.ref;
  if (!ref) throw new Error("no such VM");
  const task = await h.hypervisor.createSnapshot(ref, { name, description, includeMemory: false });
  for (;;) {
    const st = await h.hypervisor.taskStatus(task);
    if (st.status !== "running") return;
    await new Promise((r) => setTimeout(r, 5));
  }
};

beforeAll(async () => {
  h = await startHarness();
  const r = await signIn(h, "operator@example.internal");
  cookie = r.cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
});
afterAll(async () => {
  await h.close();
});

describe("snapshot delete over the app (SC-001)", () => {
  it("plans, approves on the plan page, applies, and the snapshot is gone", async () => {
    await take(9002, "before-upgrade");
    await take(9002, "scratch");
    const created = await api("POST", "/api/plans", {
      action: "snapshot.delete",
      vmid: 9002,
      params: { names: ["before-upgrade"] },
    });
    expect(created.status).toBe(201);
    const plan = (await created.json()) as PlanBody;
    expect(plan.destructive).toBe(true);
    expect(plan.steps.map((s) => s.kind)).toEqual(["snapshot.delete"]);

    const viaChat = await api("POST", `/api/plans/${encodeURIComponent(plan.id)}/approve`, {
      planVersion: plan.version,
      via: "chat",
    });
    expect(viaChat.status).toBe(400);

    const approved = await api("POST", `/api/plans/${encodeURIComponent(plan.id)}/approve`, {
      planVersion: plan.version,
      via: "plan-page",
    });
    expect(approved.status).toBe(200);
    const applied = await api("POST", `/api/plans/${encodeURIComponent(plan.id)}/apply`, {
      waitSec: 0,
    });
    expect([200, 202]).toContain(applied.status);
    const done = await settle(plan.id);
    expect(done.outcome).toBe("succeeded");
    const listed = (await (await api("GET", "/api/vms/9002/snapshots")).json()) as {
      snapshots: { name: string }[];
    };
    expect(listed.snapshots.map((s) => s.name)).toEqual(["scratch"]);
  });

  it("refuses a snapshot name the VM does not have", async () => {
    const res = await api("POST", "/api/plans", {
      action: "snapshot.delete",
      vmid: 9002,
      params: { names: ["never-taken"] },
    });
    expect(res.status).toBe(422);
  });

  it("refuses a request with no names before the gate", async () => {
    const res = await api("POST", "/api/plans", {
      action: "snapshot.delete",
      vmid: 9002,
      params: { names: [] },
    });
    expect(res.status).toBe(400);
  });
});

describe("GET /api/vms/:vmid/snapshots serves the safety fields", () => {
  it("flags safety snapshots, reads the plan id and marks past-the-rule ones", async () => {
    const plan = "urn:infra-plane:plan:0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b";
    await take(9003, "operators-own");
    for (const n of [1, 2, 3, 4]) {
      await take(
        9003,
        `ip-safety-0000000${n}`,
        n === 4 ? `infra-plane safety snapshot before plan ${plan}` : "",
      );
      await new Promise((r) => setTimeout(r, 5));
    }
    const res = await api("GET", "/api/vms/9003/snapshots");
    const body = (await res.json()) as {
      snapshots: { name: string; safety: boolean; planId: string | null; pastKeepRule: boolean }[];
    };
    const by = new Map(body.snapshots.map((s) => [s.name, s]));
    expect(by.get("operators-own")).toMatchObject({
      safety: false,
      planId: null,
      pastKeepRule: false,
    });
    expect(by.get("ip-safety-00000004")).toMatchObject({
      safety: true,
      planId: plan,
      pastKeepRule: false,
    });
    // Keep 3 by default: the oldest safety snapshot is past the rule.
    expect(by.get("ip-safety-00000001")).toMatchObject({ safety: true, pastKeepRule: true });
    expect(by.get("ip-safety-00000002")?.pastKeepRule).toBe(false);
  });
});

describe("the snapshots.propose-cleanup job kind", () => {
  it("is always offered, as a record job", () => {
    const kind = h.scheduler.jobKinds().find((k) => k.id === "snapshots.propose-cleanup");
    expect(kind).toEqual({
      id: "snapshots.propose-cleanup",
      title: "Propose safety snapshot clean-up",
      effect: "record",
    });
  });
});
