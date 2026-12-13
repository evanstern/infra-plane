// Spec 113 SC2 to SC8 over HTTP and MCP, on the real Cedar engine: a viewer, a scoped operator and
// the owner (seeded from the operator group), and an agent key per tier.
import type { AuditEntry } from "@infra-plane/core";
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

const codeOf = async (res: Response): Promise<string> =>
  ((await res.json()) as { error: { code: string } }).error.code;

const auditTools = async (): Promise<AuditEntry[]> => h.audits();

beforeAll(async () => {
  h = await startHarness({ configEnv: { IP_AUTHZ: "cedar" } });
  await open("operator"); // the owner: seeded from IP_OIDC_OPERATOR_GROUP
  // The viewer sees everything; the media operator owns node-b only.
  await as("operator", "POST", "/api/authz/bindings", {
    principal: { kind: "user", id: "fake-viewer" },
    role: "viewer",
    scope: "all",
  });
  await as("operator", "POST", "/api/authz/bindings", {
    principal: { kind: "user", id: "fake-media" },
    role: "operator",
    scope: ["node:node-b"],
  });
  await open("viewer");
  await open("media");
});
afterAll(() => h.close());

describe("sign-in and Settings (SC6, SC7)", () => {
  it("seeds the owner from the operator group and admits people with a binding only", async () => {
    const outsider = await signIn(h, "outsider@example.internal");
    expect(outsider.status).toBe(403);
    const overview = await as("operator", "GET", "/api/authz");
    expect(overview.status).toBe(200);
    const body = (await overview.json()) as {
      status: { engine: string; policiesValid: boolean };
      bindings: { role: string; principal: { kind: string; id: string } }[];
      people: { subject: string }[];
    };
    expect(body.status).toMatchObject({ engine: "cedar", policiesValid: true });
    expect(body.bindings.map((b) => `${b.principal.kind}:${b.role}`).sort()).toEqual([
      "group:owner",
      "user:operator",
      "user:viewer",
    ]);
    expect(body.people.map((p) => p.subject).sort()).toEqual([
      "fake-media",
      "fake-operator",
      "fake-viewer",
    ]);
  });

  it("only an owner reaches Settings and access (non-owners get 403)", async () => {
    for (const user of ["viewer", "media"]) {
      for (const path of [
        "/api/authz",
        "/api/agent-keys",
        "/api/mcp-upstreams",
        "/api/credentials",
        "/api/models",
      ]) {
        const res = await as(user, "GET", path);
        expect(res.status, `${user} ${path}`).toBe(403);
        expect(await codeOf(res)).toBe("authz.denied");
      }
      const add = await as(user, "POST", "/api/authz/bindings", {
        principal: { kind: "user", id: "x" },
        role: "owner",
        scope: "all",
      });
      expect(add.status).toBe(403);
    }
    expect((await as("operator", "GET", "/api/agent-keys")).status).toBe(200);
    expect((await as("operator", "GET", "/api/credentials")).status).toBe(200);
    const me = (await (await as("viewer", "GET", "/api/authz/me")).json()) as Record<
      string,
      unknown
    >;
    expect(me).toMatchObject({
      engine: "cedar",
      enforcing: true,
      settings: false,
      canChange: false,
    });
    const mine = (await (await as("operator", "GET", "/api/authz/me")).json()) as Record<
      string,
      unknown
    >;
    expect(mine).toMatchObject({ settings: true, canChange: true });
  });

  it("refuses removing or downgrading the last owner (authz.last_owner)", async () => {
    const overview = (await (await as("operator", "GET", "/api/authz")).json()) as {
      bindings: { id: string; role: string; principal: { kind: string; id: string } }[];
    };
    const owners = overview.bindings.filter((b) => b.role === "owner");
    expect(owners).toHaveLength(1);
    const only = owners[0];
    const del = await as("operator", "DELETE", `/api/authz/bindings/${only?.id}`);
    expect(del.status).toBe(409);
    expect(await codeOf(del)).toBe("authz.last_owner");
    const down = await as("operator", "PUT", `/api/authz/bindings/${only?.id}`, {
      principal: only?.principal,
      role: "operator",
      scope: "all",
    });
    expect(down.status).toBe(409);
  });

  it("the check-access form shows the deciding policies", async () => {
    const res = await as("operator", "POST", "/api/authz/check", {
      principal: { kind: "user", id: "fake-viewer" },
      action: "read",
      resource: "vm:9001",
    });
    const body = (await res.json()) as { decision: string; policyIds: string[] };
    expect(body.decision).toBe("allow");
    expect(body.policyIds).toHaveLength(1);
    const no = (await (
      await as("operator", "POST", "/api/authz/check", {
        principal: { kind: "user", id: "fake-viewer" },
        action: "change",
        resource: "vm:9001",
      })
    ).json()) as { decision: string };
    expect(no.decision).toBe("deny");
    const scoped = (await (
      await as("operator", "POST", "/api/authz/check", {
        principal: { kind: "user", id: "fake-media" },
        action: "plan.apply",
        resource: "vm:9001",
      })
    ).json()) as { decision: string };
    expect(scoped.decision).toBe("deny");
  });
});

describe("a viewer reads and cannot change (SC2)", () => {
  it("reads the inventory, in full", async () => {
    const res = await as("viewer", "GET", "/api/inventory");
    expect(res.status).toBe(200);
    const inv = (await res.json()) as { vms: { vmid: number }[] };
    expect(inv.vms.map((v) => v.vmid).sort()).toEqual([9001, 9002, 9003, 9004]);
  });

  it("is denied every plan action and write, audited as authz.denied with the policy ids", async () => {
    const plan = await as("viewer", "POST", "/api/plans", { action: "vm.reboot", vmid: 9001 });
    expect(plan.status).toBe(403);
    expect(await codeOf(plan)).toBe("authz.denied");
    const write = await as("viewer", "POST", "/api/vms/9001/snapshots", { name: "x" });
    expect(write.status).toBe(403);
    const entries = await auditTools();
    const denied = entries.filter((e) => e.tool === "authz.denied" && e.actor.kind === "operator");
    expect(denied.length).toBeGreaterThanOrEqual(2);
    expect(denied.every((e) => e.outcome === "refused")).toBe(true);
    expect(denied.some((e) => e.reason?.includes("plan.propose"))).toBe(true);
    expect(JSON.stringify(denied.map((e) => e.reason))).not.toContain("fake-media");
  });
});

describe("a scoped operator sees and acts only in scope (SC3)", () => {
  it("sees only node-b and what sits under it, in the inventory", async () => {
    const inv = (await (await as("media", "GET", "/api/inventory")).json()) as {
      nodes: { name: string }[];
      vms: { vmid: number }[];
    };
    expect(inv.nodes.map((n) => n.name)).toEqual(["node-b"]);
    expect(inv.vms.map((v) => v.vmid).sort()).toEqual([9003, 9004]);
  });

  it("cuts the Timeline, audit log and plans to scope, and refuses an out-of-scope read", async () => {
    const outPlan = await as("operator", "POST", "/api/plans", { action: "vm.reboot", vmid: 9001 });
    const inPlan = await as("operator", "POST", "/api/plans", { action: "vm.reboot", vmid: 9003 });
    expect(outPlan.status).toBe(201);
    expect(inPlan.status).toBe(201);
    const plans = (await (await as("media", "GET", "/api/plans")).json()) as {
      plans: { vmid: number }[];
    };
    expect(plans.plans.every((p) => p.vmid === 9003)).toBe(true);
    expect(plans.plans.length).toBeGreaterThan(0);
    const timeline = (await (await as("media", "GET", "/api/timeline?limit=200")).json()) as {
      events: { entity: string | null }[];
    };
    expect(
      timeline.events.every(
        (e) =>
          e.entity === "vm:9003" || e.entity === "vm:9004" || e.entity?.startsWith("node:node-b"),
      ),
    ).toBe(true);
    const audit = (await (await as("media", "GET", "/api/audit")).json()) as {
      entries: { target: { vmid?: number } | null }[];
    };
    expect(audit.entries.some((e) => e.target?.vmid === 9001)).toBe(false);
    expect(audit.entries.some((e) => e.target?.vmid === 9003)).toBe(true);
    const outsidePlanId = ((await outPlan.json()) as { id: string }).id;
    expect((await as("media", "GET", `/api/plans/${outsidePlanId}`)).status).toBe(403);
    expect((await as("media", "GET", "/api/vms/9001/snapshots")).status).toBe(403);
    expect((await as("media", "GET", "/api/vms/9003/snapshots")).status).toBe(200);
    // A node's own pages are about that node.
    expect((await as("media", "GET", "/api/nodes/node-a/resources")).status).toBe(403);
    expect((await as("media", "GET", "/api/nodes/node-b/resources")).status).not.toBe(403);
    // An estate-wide read that names no entity needs an unscoped read.
    expect((await as("media", "GET", "/api/health/report")).status).toBe(403);
  });

  it("proposes and approves in scope; not out of scope (SC4: non-destructive self-approval)", async () => {
    const plan = await as("media", "POST", "/api/plans", { action: "vm.reboot", vmid: 9003 });
    expect(plan.status).toBe(201);
    const p = (await plan.json()) as { id: string; version: number };
    const approved = await as("media", "POST", `/api/plans/${p.id}/approve`, {
      planVersion: p.version,
    });
    expect(approved.status).toBe(200);
    const out = await as("media", "POST", "/api/plans", { action: "vm.reboot", vmid: 9001 });
    expect(out.status).toBe(403);
    const ownerPlan = await as("operator", "POST", "/api/plans", {
      action: "vm.reboot",
      vmid: 9001,
    });
    const op = (await ownerPlan.json()) as { id: string; version: number };
    const refused = await as("media", "POST", `/api/plans/${op.id}/approve`, {
      planVersion: op.version,
    });
    expect(refused.status).toBe(403);
    expect(await codeOf(refused)).toBe("authz.denied");
    const viewerApprove = await as("viewer", "POST", `/api/plans/${op.id}/approve`, {
      planVersion: op.version,
    });
    expect(viewerApprove.status).toBe(403);
  });
});

describe("the proposer of a destructive plan cannot approve it (SC4)", () => {
  it("another operator in scope can", async () => {
    const ref = { node: "node-b", vmid: 9004 };
    const task = await h.hypervisor.createSnapshot(ref, {
      name: "before",
      description: "",
      includeMemory: false,
    });
    for (;;) {
      if ((await h.hypervisor.taskStatus(task)).status !== "running") break;
      await new Promise((r) => setTimeout(r, 5));
    }
    await as("operator", "POST", "/api/authz/bindings", {
      principal: { kind: "user", id: "fake-viewer" },
      role: "operator",
      scope: ["vm:9004"],
    });
    const plan = await as("media", "POST", "/api/plans", {
      action: "snapshot.rollback",
      vmid: 9004,
      params: { name: "before" },
    });
    expect(plan.status, JSON.stringify(await plan.clone().json())).toBe(201);
    const p = (await plan.json()) as { id: string; version: number; destructive: boolean };
    expect(p.destructive).toBe(true);
    const self = await as("media", "POST", `/api/plans/${p.id}/approve`, {
      planVersion: p.version,
    });
    expect(self.status).toBe(403);
    const body = (await self.json()) as { error: { message: string } };
    expect(body.error.message).toContain("cannot approve");
    const other = await as("viewer", "POST", `/api/plans/${p.id}/approve`, {
      planVersion: p.version,
    });
    expect(other.status).toBe(200);
    // The owner can too, as another person.
    const owner = await as("operator", "POST", "/api/plans", {
      action: "snapshot.rollback",
      vmid: 9004,
      params: { name: "before" },
    });
    const o = (await owner.json()) as { id: string; version: number };
    expect(
      (await as("operator", "POST", `/api/plans/${o.id}/approve`, { planVersion: o.version }))
        .status,
    ).toBe(403);
    expect(
      (await as("media", "POST", `/api/plans/${o.id}/approve`, { planVersion: o.version })).status,
    ).toBe(200);
  });
});

describe("the Inbox is cut to scope", () => {
  it("shows the scoped operator only items on entities in scope", async () => {
    const inbox = (await (await as("media", "GET", "/api/inbox")).json()) as {
      groups: { items: { entity: { kind: string; id: string } }[] }[];
      counts: { total: number };
    };
    const items = inbox.groups.flatMap((g) => g.items);
    expect(
      items.every((i) => (i.entity.kind === "vm" ? ["9003", "9004"].includes(i.entity.id) : false)),
    ).toBe(true);
    expect(inbox.counts.total).toBe(items.length);
    const all = (await (await as("viewer", "GET", "/api/inbox")).json()) as {
      counts: { total: number };
    };
    expect(all.counts.total).toBeGreaterThanOrEqual(items.length);
  });

  it("serves empty runbook and agent run lists, not a refusal, to a scoped person", async () => {
    const runs = await as("media", "GET", "/api/agents/runs");
    expect(runs.status).toBe(200);
    expect(((await runs.json()) as { runs: unknown[] }).runs).toEqual([]);
  });
});

describe("agent keys and tiers over MCP (SC5)", () => {
  const rpc = async (key: string, method: string, params?: unknown) => {
    const res = await h.app.request("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, ...(params ? { params } : {}) }),
    });
    return (await res.json()) as {
      error?: unknown;
      result?: {
        tools?: { name: string }[];
        isError?: boolean;
        structuredContent?: Record<string, unknown>;
      };
    };
  };
  const makeKey = async (tier: string | undefined) => {
    const res = await as("operator", "POST", "/api/agent-keys", {
      name: `key-${tier ?? "default"}`,
      ...(tier ? { tier } : {}),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { key: { id: string; tier: string }; secret: string };
    return body;
  };
  const toolNames = async (key: string) =>
    ((await rpc(key, "tools/list")).result?.tools ?? []).map((t) => t.name);

  it("a new key is read-only: it is offered read tools only, and cannot plan", async () => {
    const k = await makeKey(undefined);
    expect(k.key.tier).toBe("read-only");
    const names = await toolNames(k.secret);
    expect(names).toContain("list_vms");
    expect(names).not.toContain("plan_change");
    expect(names).not.toContain("apply_change");
    const call = await rpc(k.secret, "tools/call", {
      name: "plan_change",
      arguments: { action: "vm.reboot", vmid: 9003 },
    });
    expect(call.error !== undefined || call.result?.isError === true).toBe(true);
  });

  it("a reversible key plans but is not offered apply_change; a destructive key has both", async () => {
    const rev = await makeKey("reversible");
    const names = await toolNames(rev.secret);
    expect(names).toContain("plan_change");
    expect(names).not.toContain("apply_change");
    const planned = await rpc(rev.secret, "tools/call", {
      name: "plan_change",
      arguments: { action: "vm.reboot", vmid: 9003 },
    });
    expect(planned.result?.isError).not.toBe(true);
    const dest = await makeKey("destructive");
    const all = await toolNames(dest.secret);
    expect(all).toEqual(expect.arrayContaining(["plan_change", "apply_change"]));
  });

  it("the tier is checked server-side even when a hidden tool is called", async () => {
    const ro = await makeKey("read-only");
    const planId = (
      (await (
        await as("operator", "POST", "/api/plans", { action: "vm.reboot", vmid: 9003 })
      ).json()) as { id: string }
    ).id;
    const res = await rpc(ro.secret, "tools/call", { name: "apply_change", arguments: { planId } });
    expect(res.error !== undefined || res.result?.isError === true).toBe(true);
    const last = (await h.audits()).filter((e) => e.actor.kind === "agent").at(-1);
    expect(last).toBeDefined();
  });

  it("a key bound to one VM reads and plans only there; its list is cut to scope", async () => {
    const k = await makeKey("destructive");
    const bind = await as("operator", "POST", "/api/authz/bindings", {
      principal: { kind: "agent", id: k.key.id },
      role: "operator",
      scope: ["vm:9003"],
    });
    expect(bind.status).toBe(201);
    const vms = await rpc(k.secret, "tools/call", { name: "list_vms", arguments: {} });
    const list = (vms.result?.structuredContent?.vms ?? []) as { vmid: number }[];
    expect(list.map((v) => v.vmid)).toEqual([9003]);
    const other = await rpc(k.secret, "tools/call", { name: "get_vm", arguments: { vmid: 9001 } });
    expect(other.result?.isError).toBe(true);
    const denied = (await h.audits()).filter(
      (e) => e.tool === "authz.denied" && e.actor.kind === "agent",
    );
    expect(denied.length).toBeGreaterThan(0);
    const mine = await rpc(k.secret, "tools/call", { name: "get_vm", arguments: { vmid: 9003 } });
    expect(mine.result?.isError).not.toBe(true);
  });

  it("the tier can be changed by an owner and only by an owner", async () => {
    const k = await makeKey("read-only");
    const set = await as("operator", "PUT", `/api/agent-keys/${k.key.id}/tier`, {
      tier: "reversible",
    });
    expect(set.status).toBe(200);
    expect(((await set.json()) as { key: { tier: string } }).key.tier).toBe("reversible");
    expect(
      (await as("viewer", "PUT", `/api/agent-keys/${k.key.id}/tier`, { tier: "destructive" }))
        .status,
    ).toBe(403);
  });
});

describe("legacy is unchanged (SC1)", () => {
  it("a harness without IP_AUTHZ lets any operator do everything", async () => {
    const legacy = await startHarness();
    try {
      const c = (await signIn(legacy, "operator@example.internal")).cookie ?? "";
      const ctx = await legacy.app.request("/__test/web-context", {
        headers: { cookie: `ip_session=${c}` },
      });
      const csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
      const res = await legacy.app.request("/api/plans", {
        method: "POST",
        headers: {
          cookie: `ip_session=${c}`,
          origin: ORIGIN,
          "x-csrf-token": csrf,
          "content-type": "application/json",
        },
        body: JSON.stringify({ action: "vm.reboot", vmid: 9001 }),
      });
      expect(res.status).toBe(201);
      expect(legacy.authz.enforcing).toBe(false);
      // A person without the operator group is still refused at sign-in.
      expect((await signIn(legacy, "viewer@example.internal")).status).toBe(403);
    } finally {
      await legacy.close();
    }
  });
});
