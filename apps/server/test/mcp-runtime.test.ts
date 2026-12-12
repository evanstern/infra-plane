// Spec 044 T016: the runtime tools over MCP. They are registry operations (ADR-0022): present only
// when a runtime is configured, audited, effect read; plan_change takes the workload actions and
// the agent cannot approve. Fake runtimes only (OC-4).
import { createRuntimeInventoryService } from "@infra-plane/core";
import { createDemoRuntimes } from "@infra-plane/runtime-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const HOST = "docker-example-01";
let rpcId = 0;

const mint = async (h: Harness): Promise<{ secret: string; keyId: string }> => {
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
    body: JSON.stringify({ name: "runtime-tools" }),
  });
  const body = (await res.json()) as { secret: string; key: { id: string } };
  return { secret: body.secret, keyId: body.key.id };
};

const rpc = async (h: Harness, auth: string, method: string, params: unknown) => {
  const res = await h.app.request("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${auth}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
  return (await res.json()) as { result?: Record<string, unknown>; error?: unknown };
};

const call = async (h: Harness, secret: string, name: string, args: unknown) => {
  const out = await rpc(h, secret, "tools/call", { name, arguments: args });
  const r = out.result as
    | { isError?: boolean; structuredContent?: Record<string, unknown> }
    | undefined;
  return { isError: r?.isError === true, data: r?.structuredContent ?? {}, raw: out };
};

const names = async (h: Harness, secret: string) =>
  ((await rpc(h, secret, "tools/list", {})).result?.tools ?? []) as {
    name: string;
    annotations?: Record<string, unknown>;
  }[];

describe("runtime tools with hosts configured", () => {
  let h: Harness;
  let secret = "";
  let keyId = "";
  beforeAll(async () => {
    const demo = createDemoRuntimes();
    const runtime = createRuntimeInventoryService(
      demo.map((d) => ({ port: d.runtime, vmid: d.vmid })),
      { clock: () => new Date() },
    );
    await runtime.refreshNow();
    h = await startHarness({ runtime });
    ({ secret, keyId } = await mint(h));
  });
  afterAll(async () => {
    await h.close();
  });

  it("lists the three read tools, read-only, after get_backup_subject", async () => {
    const tools = await names(h, secret);
    const n = tools.map((t) => t.name);
    expect(
      n.slice(n.indexOf("get_backup_subject") + 1, n.indexOf("get_backup_subject") + 4),
    ).toEqual(["list_runtime_hosts", "get_stack", "get_workload_logs"]);
    // The health service exists whenever a runtime does (spec 045, D16): two more read tools.
    expect(n).toContain("get_health_report");
    expect(n).toContain("get_entity_health");
    expect(n).toHaveLength(43);
    for (const t of tools.filter((x) =>
      ["list_runtime_hosts", "get_stack", "get_workload_logs"].includes(x.name),
    )) {
      expect(t.annotations?.readOnlyHint).toBe(true);
    }
  });

  it("list_runtime_hosts answers the host states and is audited with the key", async () => {
    const out = await call(h, secret, "list_runtime_hosts", {});
    expect(out.isError).toBe(false);
    const hosts = out.data.hosts as { name: string; reachable: boolean }[];
    expect(hosts.map((x) => x.name)).toEqual([HOST, "docker-example-02"]);
    const entry = (await h.audits())
      .filter((a) => a.tool === "list_runtime_hosts" && a.outcome === "succeeded")
      .at(-1);
    expect(entry?.actor).toMatchObject({ kind: "agent", keyId });
  });

  it("get_stack answers the detail and refuses unknown hosts and stacks with registry codes", async () => {
    const ok = await call(h, secret, "get_stack", { host: HOST, stack: "shop" });
    expect(ok.isError).toBe(false);
    expect((ok.data.workloads as { id: string }[]).map((w) => w.id)).toContain("demo-shop-web");
    const noHost = await call(h, secret, "get_stack", { host: "nope", stack: "shop" });
    expect(noHost.isError).toBe(true);
    expect(JSON.stringify(noHost.data)).toContain("runtime.host_not_found");
    const noStack = await call(h, secret, "get_stack", { host: HOST, stack: "zzz" });
    expect(JSON.stringify(noStack.data)).toContain("not-found");
    expect((await h.audits()).filter((a) => a.tool === "get_stack").at(-1)?.outcome).toBe(
      "refused",
    );
  });

  it("get_workload_logs serves redacted lines and a search", async () => {
    const page = await call(h, secret, "get_workload_logs", {
      host: HOST,
      workloadId: "demo-shop-web",
      q: "slow",
    });
    expect(page.isError).toBe(false);
    expect(page.data).toMatchObject({
      untrusted: true,
      source: `workload logs ${HOST}/demo-shop-web`,
    });
    const content = page.data.content as { lines: { text: string }[] };
    expect(content.lines.map((l) => l.text)).toEqual(["WARN slow query (812 ms)"]);
    const bad = await call(h, secret, "get_workload_logs", {
      host: HOST,
      workloadId: "x",
      tail: 0,
    });
    expect(bad.isError).toBe(true);
    const gone = await call(h, secret, "get_workload_logs", { host: HOST, workloadId: "ghost" });
    expect(JSON.stringify(gone.data)).toContain("runtime.workload_not_found");
  });

  it("plan_change plans a workload restart; the agent cannot approve it", async () => {
    const out = await call(h, secret, "plan_change", {
      action: "workload.restart",
      host: HOST,
      workloadId: "demo-shop-web",
    });
    expect(out.isError).toBe(false);
    expect(out.data.status).toBe("pending");
    expect(out.data.target).toMatchObject({
      kind: "workload",
      host: HOST,
      workloadId: "demo-shop-web",
    });
    const entry = (await h.audits()).filter((a) => a.tool === "plan_change").at(-1);
    expect(entry?.target).toMatchObject({ host: HOST, workloadId: "demo-shop-web" });
    const tools = (await names(h, secret)).map((t) => t.name);
    expect(tools).not.toContain("approve_change");
    const missing = await call(h, secret, "plan_change", { action: "workload.stop", host: HOST });
    expect(missing.isError).toBe(true);
  });
});

describe("runtime tools without hosts", () => {
  let h: Harness;
  let secret = "";
  beforeAll(async () => {
    h = await startHarness();
    ({ secret } = await mint(h));
  });
  afterAll(async () => {
    await h.close();
  });

  it("leaves the runtime tools out of tools/list and makes a call to them unknown", async () => {
    const n = (await names(h, secret)).map((t) => t.name);
    expect(n).toHaveLength(38);
    for (const t of ["list_runtime_hosts", "get_stack", "get_workload_logs"])
      expect(n).not.toContain(t);
    const before = (await h.audits()).length;
    const out = await call(h, secret, "list_runtime_hosts", {});
    expect(out.isError || out.raw.error !== undefined).toBe(true);
    expect((await h.audits()).slice(before).filter((e) => e.tool === "list_runtime_hosts")).toEqual(
      [],
    );
  });
});
