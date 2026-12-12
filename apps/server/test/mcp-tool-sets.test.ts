// TASK-90 T010: tool sets over the MCP endpoint (spec 037 US3). A port feature that is off
// removes its operation from tools/list and makes a call to it unknown; a key that names an
// unknown tool set sees no tools.
import { createAgentKeyService } from "@infra-plane/core";
import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let h: Harness;
let secret = "";
let rpcId = 0;

const rpc = async (auth: string, method: string, params: unknown) => {
  const res = await h.app.request("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${auth}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
  return (await res.json()) as {
    result?: { tools?: { name: string }[]; isError?: boolean };
    error?: { message: string };
  };
};

const toolNames = async (auth: string) =>
  ((await rpc(auth, "tools/list", {})).result?.tools ?? []).map((t) => t.name);

beforeAll(async () => {
  const fake = createFakeHypervisor();
  h = await startHarness({
    hypervisor: { ...fake, capabilities: () => ({ ...fake.capabilities(), taskLog: false }) },
  });
  const r = await signIn(h, "operator@example.internal");
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${r.cookie}` },
  });
  const csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
  const res = await h.app.request("/api/agent-keys", {
    method: "POST",
    headers: {
      cookie: `ip_session=${r.cookie}`,
      origin: ORIGIN,
      "x-csrf-token": csrf,
      "content-type": "application/json",
    },
    body: JSON.stringify({ name: "tool-sets" }),
  });
  secret = ((await res.json()) as { secret: string }).secret;
});
afterAll(async () => {
  await h.close();
});

describe("tool sets over MCP (T010)", () => {
  it("an adapter with taskLog off drops get_task_log and nothing else", async () => {
    const names = await toolNames(secret);
    expect(names).toHaveLength(25);
    expect(names).not.toContain("get_task_log");
    expect(names).toContain("list_plans");
  });

  it("a call to the dropped operation is an unknown tool and writes no audit entry", async () => {
    const before = (await h.audits()).length;
    const out = await rpc(secret, "tools/call", {
      name: "get_task_log",
      arguments: { planId: "urn:infra-plane:plan:00000000-0000-0000-0000-000000000000" },
    });
    const text = JSON.stringify(out);
    expect(out.error !== undefined || out.result?.isError === true).toBe(true);
    expect(text.toLowerCase()).toContain("not found");
    expect((await h.audits()).slice(before).filter((e) => e.tool === "get_task_log")).toEqual([]);
  });

  it("an agent key sees the schedule reads and cannot call a schedule write", async () => {
    const names = await toolNames(secret);
    expect(names).toEqual(expect.arrayContaining(["schedule_list", "schedule_runs"]));
    for (const w of ["create", "update", "pause", "resume", "delete", "run_now"]) {
      expect(names).not.toContain(`schedule_${w}`);
    }
    const out = await rpc(secret, "tools/call", {
      name: "schedule_create",
      arguments: {
        title: "x",
        jobKind: "sources.check",
        cadence: { kind: "every", n: 15, unit: "minutes" },
      },
    });
    expect(out.error !== undefined || out.result?.isError === true).toBe(true);
    expect(JSON.stringify(out).toLowerCase()).toContain("not found");
    expect(await h.scheduler.list()).toEqual([]);
  });

  it("a key naming an unknown tool set sees no tools", async () => {
    const warn = console.warn;
    const warnings: string[] = [];
    console.warn = (...a: unknown[]) => void warnings.push(a.join(" "));
    try {
      const { secret: odd } = await createAgentKeyService(h.store).create(
        "odd",
        "operator@example.internal",
        "agent.nope",
      );
      expect(await toolNames(odd)).toEqual([]);
      expect(warnings.filter((w) => w.includes("agent.nope"))).toHaveLength(1);
      const out = await rpc(odd, "tools/call", { name: "whoami", arguments: {} });
      expect(out.error !== undefined || out.result?.isError === true).toBe(true);
    } finally {
      console.warn = warn;
    }
  });
});
