// US2 over both surfaces (T066, T067; the surface half of SC-004): plan → approve → apply through
// the UI API and through MCP tools, every refusal case refused AND audited, no approve tool.

import {
  planLogEndFrameSchema,
  planLogLineFrameSchema,
  planLogTruncatedFrameSchema,
} from "@infra-plane/contracts";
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

interface Operator {
  readonly cookie: string;
  readonly csrf: string;
}
interface PlanBody {
  id: string;
  version: number;
  status: string;
  outcome: string | null;
  steps: { status: string; taskRef: string | null }[];
  error?: { code: string; message: string };
  approval?: { decision: string } | null;
  trail?: { tool: string }[];
}

const signInOperator = async (): Promise<Operator> => {
  const r = await signIn(h, "operator@example.internal");
  if (!r.cookie) throw new Error("no session cookie");
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${r.cookie}` },
  });
  return { cookie: r.cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};

const api = (op: Operator, method: string, path: string, body?: unknown) =>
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

const enc = encodeURIComponent;

/** The `event:` and `data:` of each block of a server-sent event body. */
const sseFrames = (body: string): { event: string; data: string }[] =>
  body
    .split("\n\n")
    .map((block) => {
      const lines = block.split("\n");
      return {
        event:
          lines
            .find((l) => l.startsWith("event:"))
            ?.slice(6)
            .trim() ?? "",
        data:
          lines
            .find((l) => l.startsWith("data:"))
            ?.slice(5)
            .trim() ?? "",
      };
    })
    .filter((f) => f.event !== "");

const plan = async (op: Operator, action: string, vmid: number, params: object = {}) => {
  const res = await api(op, "POST", "/api/plans", { action, vmid, params });
  return { status: res.status, body: (await res.json()) as PlanBody };
};
const approve = async (op: Operator, p: PlanBody) =>
  api(op, "POST", `/api/plans/${enc(p.id)}/approve`, { planVersion: p.version });
const apply = async (op: Operator, id: string) => {
  const res = await api(op, "POST", `/api/plans/${enc(id)}/apply`, {});
  return { status: res.status, body: (await res.json()) as PlanBody };
};

const lastAudit = async (tool: string): Promise<AuditEntry | undefined> =>
  (await h.audits()).filter((a) => a.tool === tool).at(-1);

let rpcId = 0;
const mcp = async (secret: string, name: string, args: unknown) => {
  const res = await h.app.request("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${secret}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: ++rpcId,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  const out = (await res.json()) as {
    result?: {
      isError?: boolean;
      structuredContent?: Record<string, unknown>;
      content: { text?: string }[];
    };
  };
  return {
    isError: out.result?.isError === true,
    data: (out.result?.structuredContent ?? {}) as unknown as PlanBody,
    text: out.result?.content?.[0]?.text ?? "",
  };
};

const createKey = async (op: Operator): Promise<string> => {
  const res = await api(op, "POST", "/api/agent-keys", { name: "plans-test" });
  return ((await res.json()) as { secret: string }).secret;
};

describe("UI: plan → approve → apply", () => {
  it("reboots a VM through the gate and audits the whole trail", async () => {
    const op = await signInOperator();
    const p = await plan(op, "vm.reboot", 9001);
    expect(p.status).toBe(201);
    expect(p.body.status).toBe("pending");

    const a = await approve(op, p.body);
    expect(a.status).toBe(200);

    const done = await apply(op, p.body.id);
    expect(done.status).toBe(200);
    expect(done.body.status).toBe("applied");
    expect(done.body.outcome).toBe("succeeded");
    expect(done.body.steps[0]?.taskRef).toBeTruthy();

    const view = (await (await api(op, "GET", `/api/plans/${enc(p.body.id)}`)).json()) as PlanBody;
    expect(view.approval?.decision).toBe("approve");
    const tools = (view.trail ?? []).map((t) => t.tool);
    expect(tools).toEqual(
      expect.arrayContaining(["plan_change", "apply_change.intent", "apply_change.outcome"]),
    );

    const audits = (await h.audits()).filter((e) => e.planId === p.body.id).map((e) => e.tool);
    // intent precedes outcome
    expect(audits.indexOf("apply_change.intent")).toBeLessThan(
      audits.indexOf("apply_change.outcome"),
    );
    expect(await h.verifyAudit()).toEqual({ intact: true });
  });

  it("Approve and run is two gate calls: one approval entry, then the apply entries (ADR-0130)", async () => {
    const op = await signInOperator();
    const p = await plan(op, "vm.reboot", 9001);
    expect((await approve(op, p.body)).status).toBe(200);
    expect((await apply(op, p.body.id)).status).toBe(200);
    const tools = (await h.audits()).filter((e) => e.planId === p.body.id).map((e) => e.tool);
    const approvals = tools.filter((t) => t.startsWith("approve"));
    expect(approvals).toHaveLength(1);
    expect(tools.indexOf(approvals[0] as string)).toBeLessThan(
      tools.indexOf("apply_change.intent"),
    );
    expect(tools).toContain("apply_change.outcome");
    expect(await h.verifyAudit()).toEqual({ intact: true });
  });

  it("streams the task log and ends when the plan is final", async () => {
    const op = await signInOperator();
    const p = await plan(op, "vm.reboot", 9002);
    await approve(op, p.body);
    await apply(op, p.body.id);
    const res = await api(op, "GET", `/api/plans/${enc(p.body.id)}/log`);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("event: line");
    expect(text).toContain("event: end");
  });

  it("every frame of the task log stream parses against its contract schema", async () => {
    const op = await signInOperator();
    const p = await plan(op, "vm.reboot", 9002);
    await approve(op, p.body);
    await apply(op, p.body.id);
    const res = await api(op, "GET", `/api/plans/${enc(p.body.id)}/log`);
    const frames = sseFrames(await res.text());
    const kinds = new Set(frames.map((f) => f.event));
    expect(kinds).toEqual(new Set(["line", "end"]));
    for (const f of frames) {
      const schema = f.event === "line" ? planLogLineFrameSchema : planLogEndFrameSchema;
      expect(schema.safeParse(JSON.parse(f.data)).success, f.data).toBe(true);
    }
    expect(JSON.parse(frames.at(-1)?.data ?? "{}")).toEqual({
      status: "applied",
      outcome: "succeeded",
    });
  });

  it("a cut task log sends a truncated frame that parses against its schema", async () => {
    const small = await startHarness({ taskLogMaxLines: 1 });
    try {
      const r = await signIn(small, "operator@example.internal");
      const ctx = await small.app.request("/__test/web-context", {
        headers: { cookie: `ip_session=${r.cookie}` },
      });
      const op = {
        cookie: r.cookie ?? "",
        csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken,
      };
      const call = (method: string, path: string, body?: unknown) =>
        small.app.request(path, {
          method,
          headers: {
            cookie: `ip_session=${op.cookie}`,
            origin: ORIGIN,
            "x-csrf-token": op.csrf,
            "content-type": "application/json",
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
      const made = (await (
        await call("POST", "/api/plans", { action: "vm.reboot", vmid: 9002, params: {} })
      ).json()) as PlanBody;
      await call("POST", `/api/plans/${enc(made.id)}/approve`, { planVersion: made.version });
      await call("POST", `/api/plans/${enc(made.id)}/apply`, {});
      const frames = sseFrames(await (await call("GET", `/api/plans/${enc(made.id)}/log`)).text());
      const truncated = frames.filter((f) => f.event === "truncated");
      expect(truncated.length).toBeGreaterThan(0);
      for (const f of truncated) {
        expect(planLogTruncatedFrameSchema.safeParse(JSON.parse(f.data)).success, f.data).toBe(
          true,
        );
      }
      for (const f of frames.filter((x) => x.event === "line")) {
        expect(planLogLineFrameSchema.safeParse(JSON.parse(f.data)).success, f.data).toBe(true);
      }
    } finally {
      await small.close();
    }
  });

  it("carries receive times on line events, identical on replay", async () => {
    const op = await signInOperator();
    const p = await plan(op, "vm.reboot", 9002);
    await approve(op, p.body);
    await apply(op, p.body.id);
    const lineEvents = async () => {
      const res = await api(op, "GET", `/api/plans/${enc(p.body.id)}/log`);
      const out: { step: number; n: number; text: string; at?: string }[] = [];
      for (const block of (await res.text()).split("\n\n")) {
        if (!block.includes("event: line")) continue;
        const data = block.split("\n").find((l) => l.startsWith("data:"));
        if (data) out.push(JSON.parse(data.slice(5)));
      }
      return out;
    };
    const first = await lineEvents();
    expect(first.length).toBeGreaterThan(0);
    for (const l of first) expect(l.at).toMatch(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/);
    const second = await lineEvents();
    expect(second.map((l) => l.at)).toEqual(first.map((l) => l.at));
    expect(second).toEqual(first);
  });
});

describe("UI refusals are refused and audited", () => {
  const refusedWith = async (tool: string, reason: RegExp) => {
    const e = await lastAudit(tool);
    expect(e?.outcome).toBe("refused");
    expect(e?.reason ?? "").toMatch(reason);
  };

  it("apply of a pending plan", async () => {
    const op = await signInOperator();
    const p = await plan(op, "vm.start", 9004);
    const r = await apply(op, p.body.id);
    expect(r.status).toBe(409);
    expect(r.body.error?.code).toBe("not-approved");
    await refusedWith("apply_change", /not approved/);
  });

  it("approve with a stale planVersion", async () => {
    const op = await signInOperator();
    const p = await plan(op, "vm.start", 9004);
    const r = await api(op, "POST", `/api/plans/${enc(p.body.id)}/approve`, {
      planVersion: p.body.version + 5,
    });
    expect(r.status).toBe(409);
    await refusedWith("approve", /changed since/);
  });

  it("apply of a rejected plan", async () => {
    const op = await signInOperator();
    const p = await plan(op, "vm.start", 9004);
    await api(op, "POST", `/api/plans/${enc(p.body.id)}/reject`, { planVersion: p.body.version });
    const r = await apply(op, p.body.id);
    expect(r.body.error?.code).toBe("rejected");
    await refusedWith("apply_change", /rejected/);
  });

  it("apply of an expired plan", async () => {
    const op = await signInOperator();
    const p = await plan(op, "vm.start", 9004);
    await approve(op, p.body);
    h.advance(16 * 60_000);
    const r = await apply(op, p.body.id);
    expect(r.body.error?.code).toBe("expired");
    await refusedWith("apply_change", /expired/);
  });

  it("apply after the VM changed (drift) invalidates the plan", async () => {
    const op = await signInOperator();
    const p = await plan(op, "vm.shutdown", 9003);
    await approve(op, p.body);
    h.hypervisor.setStatus(9003, "stopped");
    const r = await apply(op, p.body.id);
    expect(r.body.error?.code).toBe("drift");
    await refusedWith("apply_change", /changed since the plan/);
    const view = (await (await api(op, "GET", `/api/plans/${enc(p.body.id)}`)).json()) as PlanBody;
    expect(view.status).toBe("invalid");
    h.hypervisor.setStatus(9003, "running");
  });

  it("a second apply of an applied plan", async () => {
    const op = await signInOperator();
    const p = await plan(op, "vm.reboot", 9001);
    await approve(op, p.body);
    await apply(op, p.body.id);
    const again = await apply(op, p.body.id);
    expect(again.body.error?.code).toBe("already-applied");
    await refusedWith("apply_change", /already applied/);
  });

  it("bad input and unknown VMs at plan time", async () => {
    const op = await signInOperator();
    expect((await plan(op, "vm.explode", 9001)).status).toBe(400); // bad-input is 400 in the registry
    await refusedWith("plan_change", /action: Invalid option/); // the boundary schema names the field
    expect((await plan(op, "vm.start", 4242)).status).toBe(404);
    expect((await plan(op, "vm.start", 9001)).status).toBe(422); // already running: precheck
    await refusedWith("plan_change", /.+/);
  });
});

describe("MCP: agents plan and apply, never approve", () => {
  it("offers no approve or reject tool", async () => {
    const op = await signInOperator();
    const secret = await createKey(op);
    const res = await h.app.request("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method: "tools/list", params: {} }),
    });
    const names = (
      (await res.json()) as { result: { tools: { name: string }[] } }
    ).result.tools.map((t) => t.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "plan_change",
        "get_plan",
        "apply_change",
        "get_task_log",
        "list_plans",
      ]),
    );
    expect(names.some((n) => /approve|reject/.test(n))).toBe(false);
  });

  it("an agent plans, the operator approves in the UI, the agent applies", async () => {
    const op = await signInOperator();
    const secret = await createKey(op);
    const planned = await mcp(secret, "plan_change", { action: "vm.reboot", vmid: 9002 });
    expect(planned.isError).toBe(false);
    expect(planned.data.status).toBe("pending");
    const created = (await h.audits()).filter(
      (e) => e.tool === "plan_change" && e.outcome === "succeeded",
    );
    expect(created.at(-1)?.planId).toBe(planned.data.id);

    const early = await mcp(secret, "apply_change", { planId: planned.data.id });
    expect(early.isError).toBe(true);
    expect(early.text).toMatch(/not-approved/);
    const refused = await lastAudit("apply_change");
    expect(refused?.outcome).toBe("refused");
    expect(refused?.actor.kind).toBe("agent");

    expect((await approve(op, planned.data)).status).toBe(200);
    const done = await mcp(secret, "apply_change", { planId: planned.data.id, waitSec: 10 });
    expect(done.isError).toBe(false);
    expect(done.data.status).toBe("applied");
    expect(done.data.outcome).toBe("succeeded");

    const log = await mcp(secret, "get_task_log", { planId: planned.data.id });
    expect(log.isError).toBe(false);
    expect(log.data).toMatchObject({ untrusted: true, source: expect.any(String) });
    const logged = (log.data as unknown as { content: unknown }).content as unknown as {
      lines: { n: number; text: string; at: string | null }[];
      nextLine: number;
      truncated: boolean;
    };
    expect(logged.lines.length).toBeGreaterThan(0);
    for (const l of logged.lines) expect(typeof l.at).toBe("string");
    expect(logged.truncated).toBe(false);

    const listed = await mcp(secret, "list_plans", { vmid: 9002, status: "applied" });
    expect(
      (listed.data as unknown as { plans: { id: string }[] }).plans.map((p) => p.id),
    ).toContain(planned.data.id);
  });

  it("the gate refuses an agent approval even without a tool (defence in depth)", async () => {
    const op = await signInOperator();
    const p = await plan(op, "vm.start", 9004);
    await expect(
      h.gate.approve({ kind: "agent", keyId: "k" }, "agent", p.body.id, p.body.version),
    ).rejects.toMatchObject({ code: "not-operator" });
  });
});
