// US1 over HTTP: GET /api/inventory, the SSE stream and the MCP read tools, with audit.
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
interface InventoryBody {
  nodes: { name: string }[];
  vms: { vmid: number; name: string; status: string; node: string }[];
  confirmedAt: string | null;
  stale: boolean;
}

const signInOperator = async (): Promise<Operator> => {
  const r = await signIn(h, "operator@example.internal");
  if (!r.cookie) throw new Error("no session cookie");
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${r.cookie}` },
  });
  return { cookie: r.cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};

const get = (op: Operator, path: string, signal?: AbortSignal) =>
  h.app.request(path, {
    headers: { cookie: `ip_session=${op.cookie}`, origin: ORIGIN, "x-csrf-token": op.csrf },
    ...(signal ? { signal } : {}),
  });

let rpcId = 0;
const mcpCall = async (secret: string, method: string, params: unknown) => {
  const res = await h.app.request("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${secret}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
  return (await res.json()) as {
    result?: { isError?: boolean; structuredContent?: Record<string, unknown>; content: unknown[] };
  };
};

const inv = (out: { result?: { structuredContent?: unknown } }): InventoryBody =>
  (out.result?.structuredContent ?? {}) as InventoryBody;

const createKey = async (op: Operator): Promise<string> => {
  const res = await h.app.request("/api/agent-keys", {
    method: "POST",
    headers: {
      cookie: `ip_session=${op.cookie}`,
      origin: ORIGIN,
      "x-csrf-token": op.csrf,
      "content-type": "application/json",
    },
    body: JSON.stringify({ name: "inventory-test" }),
  });
  return ((await res.json()) as { secret: string }).secret;
};

describe("GET /api/inventory", () => {
  it("requires a session", async () => {
    expect((await h.app.request("/api/inventory")).status).toBe(401);
  });

  it("returns the four demo VMs and hides templates and containers", async () => {
    const op = await signInOperator();
    const res = await get(op, "/api/inventory");
    expect(res.status).toBe(200);
    const body = (await res.json()) as InventoryBody;
    expect(body.vms.map((v) => v.vmid).sort()).toEqual([9001, 9002, 9003, 9004]);
    expect(body.nodes.map((n) => n.name)).toEqual(["node-a", "node-b"]);
    expect(body.stale).toBe(false);
    expect(new Date(body.confirmedAt ?? "").toISOString()).toBe(body.confirmedAt);
    const last = (await h.audits()).at(-1);
    expect(last).toMatchObject({
      tool: "inventory.read",
      surface: "ui",
      outcome: "succeeded",
      actor: { kind: "operator" },
    });
  });
});

describe("live changes", () => {
  it("shows an out-of-band change after a refresh and streams it over SSE", async () => {
    const op = await signInOperator();
    const abort = new AbortController();
    const res = await get(op, "/api/inventory/events", abort.signal);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const nextEvent = async (): Promise<{ event: string; data: InventoryBody }> => {
      for (;;) {
        const end = buffer.indexOf("\n\n");
        if (end >= 0) {
          const raw = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const event = /^event: (.*)$/m.exec(raw)?.[1];
          const data = /^data: (.*)$/m.exec(raw)?.[1];
          if (event && data) return { event, data: JSON.parse(data) as InventoryBody };
          continue;
        }
        const chunk = await reader.read();
        if (chunk.done) throw new Error("stream ended");
        buffer += decoder.decode(chunk.value, { stream: true });
      }
    };

    const first = await nextEvent();
    expect(first.event).toBe("snapshot");
    expect(first.data.vms.find((v) => v.vmid === 9001)?.status).toBe("running");

    h.hypervisor.setStatus("demo-web", "stopped");
    await h.inventory.refreshNow();
    const change = await nextEvent();
    expect(change.event).toBe("change");
    expect(change.data.vms.find((v) => v.vmid === 9001)?.status).toBe("stopped");

    const after = (await (await get(op, "/api/inventory")).json()) as InventoryBody;
    expect(after.vms.find((v) => v.vmid === 9001)?.status).toBe("stopped");

    abort.abort();
    await reader.cancel().catch(() => {});
    const audits = (await h.audits()).filter((e) => e.tool === "inventory.watch");
    expect(audits).toHaveLength(1);
    h.hypervisor.setStatus("demo-web", "running");
    await h.inventory.refreshNow();
  });
});

describe("MCP inventory tools", () => {
  it("list_vms returns the same inventory with staleness, and audits the call", async () => {
    const op = await signInOperator();
    const secret = await createKey(op);
    const out = await mcpCall(secret, "tools/call", { name: "list_vms", arguments: {} });
    const sc = inv(out);
    expect(sc.vms.map((v) => v.vmid).sort()).toEqual([9001, 9002, 9003, 9004]);
    expect(sc.stale).toBe(false);
    expect(sc.confirmedAt).not.toBeNull();

    const onB = await mcpCall(secret, "tools/call", {
      name: "list_vms",
      arguments: { node: "node-b" },
    });
    const sb = inv(onB);
    expect(sb.vms.map((v) => v.vmid).sort()).toEqual([9003, 9004]);

    const nodes = await mcpCall(secret, "tools/call", { name: "list_nodes", arguments: {} });
    expect(inv(nodes).nodes).toHaveLength(2);

    const entries = (await h.audits()).filter((e) => e.tool === "list_vms");
    expect(entries.map((e) => e.outcome)).toEqual(["allowed", "succeeded", "allowed", "succeeded"]);
    expect(entries[0]?.surface).toBe("mcp");
  });

  it("get_vm reads one VM; an unknown vmid is a refused tool error", async () => {
    const op = await signInOperator();
    const secret = await createKey(op);
    const ok = await mcpCall(secret, "tools/call", { name: "get_vm", arguments: { vmid: 9002 } });
    expect(ok.result?.isError).toBeUndefined();
    expect(ok.result?.structuredContent).toMatchObject({ vm: { vmid: 9002, name: "demo-db" } });

    const bad = await mcpCall(secret, "tools/call", { name: "get_vm", arguments: { vmid: 1 } });
    expect(bad.result?.isError).toBe(true);
    expect(JSON.stringify(bad.result?.content)).toContain("no such VM");
    const entries = (await h.audits()).filter((e) => e.tool === "get_vm");
    expect(entries.at(-1)).toMatchObject({ outcome: "refused", reason: "no such VM" });
  });

  it("tools carry read-only annotations", async () => {
    const op = await signInOperator();
    const secret = await createKey(op);
    const res = (await mcpCall(secret, "tools/list", {})) as unknown as {
      result: { tools: { name: string; annotations?: { readOnlyHint?: boolean } }[] };
    };
    for (const name of ["list_nodes", "list_vms", "get_vm"]) {
      expect(res.result.tools.find((t) => t.name === name)?.annotations?.readOnlyHint).toBe(true);
    }
  });
});
