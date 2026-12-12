// Spec 044 T015: the runtime routes over HTTP: reads audited, registry codes, SSE follow that ends
// on disconnect, and workload plans through POST /api/plans. Fake runtimes only (OC-4).
import { runtimeLogLineSchema, workloadLogEndFrameSchema } from "@infra-plane/contracts";
import { createRuntimeInventoryService, type RuntimeInventoryService } from "@infra-plane/core";
import { createDemoRuntimes, type FakeRuntime } from "@infra-plane/runtime-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const HOST = "docker-example-01";
const enc = encodeURIComponent;

interface Operator {
  readonly cookie: string;
  readonly csrf: string;
}

const operatorOf = async (h: Harness): Promise<Operator> => {
  const r = await signIn(h, "operator@example.internal");
  const cookie = r.cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  return { cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};

const api = (h: Harness, op: Operator, method: string, path: string, body?: unknown) =>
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

describe("runtime routes with hosts configured", () => {
  let h: Harness;
  let op: Operator;
  let runtime: RuntimeInventoryService;
  let hosts: FakeRuntime[];

  beforeAll(async () => {
    const demo = createDemoRuntimes();
    hosts = demo.map((d) => d.runtime);
    runtime = createRuntimeInventoryService(
      demo.map((d) => ({ port: d.runtime, vmid: d.vmid })),
      { clock: () => new Date() },
    );
    await runtime.refreshNow();
    h = await startHarness({ runtime });
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });

  const lastAudit = async (tool: string) =>
    (await h.audits()).filter((a) => a.tool === tool).at(-1);

  it("GET /api/runtime/hosts lists the hosts with their stacks and audits the read", async () => {
    const res = await api(h, op, "GET", "/api/runtime/hosts");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      name: string;
      vmid: number | null;
      reachable: boolean;
      stacks: { name: string }[];
    }[];
    expect(body.map((x) => x.name)).toEqual([HOST, "docker-example-02"]);
    expect(body[0]?.vmid).toBe(9001);
    expect(body[0]?.reachable).toBe(true);
    expect(body[0]?.stacks.map((s) => s.name)).toContain("shop");
    expect((await lastAudit("runtime.hosts"))?.outcome).toBe("succeeded");
  });

  it("GET a stack answers workloads, volumes and networks; absent sections are omitted", async () => {
    const res = await api(h, op, "GET", `/api/runtime/hosts/${enc(HOST)}/stacks/shop`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      workloads: { id: string }[];
      volumes?: unknown[];
      networks?: unknown[];
    };
    expect(body.workloads.map((w) => w.id)).toContain("demo-shop-web");
    expect(body.volumes?.length).toBeGreaterThan(0);
    expect(body.networks?.length).toBeGreaterThan(0);
    const db = await api(h, op, "GET", "/api/runtime/hosts/docker-example-02/stacks/metrics");
    expect(Object.keys((await db.json()) as object)).not.toContain("networks");
    expect((await lastAudit("runtime.stack"))?.target).toMatchObject({
      host: "docker-example-02",
      stack: "metrics",
    });
  });

  it("refuses an unknown host and an unknown stack with registry codes, audited", async () => {
    const a = await api(h, op, "GET", "/api/runtime/hosts/nope/stacks/shop");
    expect(a.status).toBe(404);
    expect(((await a.json()) as { error: { code: string } }).error.code).toBe(
      "runtime.host_not_found",
    );
    expect((await lastAudit("runtime.stack"))?.outcome).toBe("refused");
    const b = await api(h, op, "GET", `/api/runtime/hosts/${HOST}/stacks/nothing`);
    expect(b.status).toBe(404);
    expect(((await b.json()) as { error: { code: string } }).error.code).toBe("not-found");
  });

  it("serves logs: default tail, search, and redaction", async () => {
    hosts[0]?.emitLine("demo-shop-web", "auth token=abc123 accepted");
    const res = await api(h, op, "GET", `/api/runtime/hosts/${HOST}/workloads/demo-shop-web/logs`);
    expect(res.status).toBe(200);
    const page = (await res.json()) as {
      lines: { text: string }[];
      truncated: boolean;
      searchedLines: number;
    };
    expect(page.lines.at(-1)?.text).toBe("auth [redacted] accepted");
    expect(page.searchedLines).toBe(page.lines.length);
    const q = await api(
      h,
      op,
      "GET",
      `/api/runtime/hosts/${HOST}/workloads/demo-shop-web/logs?q=slow&tail=5`,
    );
    const hit = (await q.json()) as { lines: { text: string }[] };
    expect(hit.lines.map((l) => l.text)).toEqual(["WARN slow query (812 ms)"]);
    const audit = await lastAudit("runtime.logs");
    expect(audit?.outcome).toBe("succeeded");
    expect(JSON.stringify(audit)).not.toContain("abc123");
  });

  it("answers bad input, an unknown workload and an unreachable host with their codes", async () => {
    const bad = await api(
      h,
      op,
      "GET",
      `/api/runtime/hosts/${HOST}/workloads/demo-shop-web/logs?tail=0`,
    );
    expect(bad.status).toBe(400);
    const none = await api(h, op, "GET", `/api/runtime/hosts/${HOST}/workloads/ghost/logs`);
    expect(none.status).toBe(404);
    expect(((await none.json()) as { error: { code: string } }).error.code).toBe(
      "runtime.workload_not_found",
    );
    hosts[1]?.setUnreachable(true);
    const down = await api(
      h,
      op,
      "GET",
      "/api/runtime/hosts/docker-example-02/workloads/demo-metrics-prom/logs",
    );
    expect(down.status).toBe(502);
    expect(((await down.json()) as { error: { code: string } }).error.code).toBe(
      "runtime.unreachable",
    );
    hosts[1]?.setUnreachable(false);
  });

  it("a host without log following refuses the stream with runtime.unsupported", async () => {
    hosts[1]?.dropCapability("logsFollow");
    const res = await api(
      h,
      op,
      "GET",
      "/api/runtime/hosts/docker-example-02/workloads/demo-metrics-prom/logs/stream",
    );
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "runtime.unsupported",
    );
  });

  it("the follow stream delivers new lines and ends when the client disconnects", async () => {
    const rt = hosts[0] as FakeRuntime;
    let seen: AbortSignal | null = null;
    const original = rt.followLogs.bind(rt);
    rt.followLogs = (id, o) => {
      seen = o.signal;
      return original(id, o);
    };
    const res = await api(
      h,
      op,
      "GET",
      `/api/runtime/hosts/${HOST}/workloads/demo-shop-web/logs/stream`,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    const decoder = new TextDecoder();
    let text = "";
    const until = async (needle: string) => {
      const deadline = Date.now() + 3000;
      while (!text.includes(needle) && Date.now() < deadline) {
        const r = await reader.read();
        if (r.done) break;
        text += decoder.decode(r.value);
      }
    };
    await new Promise((r) => setTimeout(r, 50));
    rt.emitLine("demo-shop-web", "followed line one");
    await until("followed line one");
    expect(text).toContain("event: line");
    expect(text).toContain("followed line one");
    await reader.cancel();
    const deadline = Date.now() + 2000;
    while (!(seen as AbortSignal | null)?.aborted && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 20));
    }
    expect((seen as AbortSignal | null)?.aborted).toBe(true);
    rt.followLogs = original;
    expect((await lastAudit("runtime.logs_follow"))?.outcome).toBe("succeeded");
  });

  it("the follow stream's end frame parses against its schema", async () => {
    const rt = hosts[0] as FakeRuntime;
    const original = rt.followLogs.bind(rt);
    rt.followLogs = async function* () {
      yield {
        at: new Date("2026-12-12T10:00:00Z"),
        workloadId: "demo-shop-web",
        stream: "stdout",
        text: "last",
      };
    } as typeof rt.followLogs;
    try {
      const res = await api(
        h,
        op,
        "GET",
        `/api/runtime/hosts/${HOST}/workloads/demo-shop-web/logs/stream`,
      );
      const text = await res.text();
      const blocks = text.split("\n\n").filter((b) => b.includes("event:"));
      const kinds = blocks.map((b) =>
        b
          .split("\n")
          .find((l) => l.startsWith("event:"))
          ?.slice(6)
          .trim(),
      );
      expect(kinds).toEqual(["line", "end"]);
      const end = blocks[1]?.split("\n").find((l) => l.startsWith("data:"));
      expect(workloadLogEndFrameSchema.safeParse(JSON.parse(end?.slice(5) ?? "null")).success).toBe(
        true,
      );
      expect(
        runtimeLogLineSchema.safeParse(
          JSON.parse(
            blocks[0]
              ?.split("\n")
              .find((l) => l.startsWith("data:"))
              ?.slice(5) ?? "null",
          ),
        ).success,
      ).toBe(true);
    } finally {
      rt.followLogs = original;
    }
  });

  it("POST /api/plans plans a workload restart, and approve then apply restarts it", async () => {
    const res = await api(h, op, "POST", "/api/plans", {
      action: "workload.restart",
      host: HOST,
      workloadId: "demo-shop-web",
    });
    expect(res.status).toBe(201);
    const plan = (await res.json()) as {
      id: string;
      version: number;
      target: { kind: string; host: string; workloadId: string };
      vmid: number | null;
      status: string;
    };
    expect(plan.target).toMatchObject({
      kind: "workload",
      host: HOST,
      workloadId: "demo-shop-web",
    });
    expect(plan.vmid).toBe(9001);
    expect(plan.status).toBe("pending");
    const before = (await hosts[0]?.getWorkload("demo-shop-web"))?.restartCount ?? 0;
    const ok = await api(h, op, "POST", `/api/plans/${enc(plan.id)}/approve`, {
      planVersion: plan.version,
    });
    expect(ok.status).toBe(200);
    const done = await api(h, op, "POST", `/api/plans/${enc(plan.id)}/apply`, {});
    expect(done.status).toBe(200);
    expect(((await done.json()) as { status: string }).status).toBe("applied");
    expect((await hosts[0]?.getWorkload("demo-shop-web"))?.restartCount).toBeGreaterThan(before);
    expect((await lastAudit("plan_change"))?.target).toMatchObject({
      host: HOST,
      workloadId: "demo-shop-web",
    });
    // All three audit entries of the plan carry the plan's workload target, stack included (D39).
    const stack = (plan.target as unknown as { stack: string }).stack;
    expect(stack).toBeTruthy();
    for (const tool of ["plan_change", "approve", "apply_change.outcome"]) {
      const entry = (await h.audits())
        .filter((a) => a.tool === tool && a.planId === plan.id && a.outcome !== "allowed")
        .at(-1);
      expect(entry?.target, tool).toMatchObject({
        host: HOST,
        stack,
        workloadId: "demo-shop-web",
        workloadName: expect.any(String),
        vmid: 9001,
      });
    }
  });

  it("refuses a workload plan for an unknown host and a malformed request", async () => {
    const a = await api(h, op, "POST", "/api/plans", {
      action: "workload.stop",
      host: "nope",
      workloadId: "x",
    });
    expect(a.status).toBe(404);
    expect(((await a.json()) as { error: { code: string } }).error.code).toBe(
      "runtime.host_not_found",
    );
    const b = await api(h, op, "POST", "/api/plans", { action: "workload.stop", vmid: 9001 });
    expect(b.status).toBe(400);
    const c = await api(h, op, "POST", "/api/plans", { action: "vm.start" });
    expect(c.status).toBe(400);
  });
});

describe("runtime routes without hosts", () => {
  let h: Harness;
  let op: Operator;
  beforeAll(async () => {
    h = await startHarness();
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });

  it("answers not-found for every runtime route (the feature is absent, FR-014)", async () => {
    for (const path of [
      "/api/runtime/hosts",
      `/api/runtime/hosts/${HOST}/stacks/shop`,
      `/api/runtime/hosts/${HOST}/workloads/x/logs`,
      `/api/runtime/hosts/${HOST}/workloads/x/logs/stream`,
    ]) {
      const res = await api(h, op, "GET", path);
      expect(res.status, path).toBe(404);
    }
    const plan = await api(h, op, "POST", "/api/plans", {
      action: "workload.restart",
      host: HOST,
      workloadId: "x",
    });
    expect(plan.status).toBe(404);
    expect(((await plan.json()) as { error: { code: string } }).error.code).toBe(
      "runtime.host_not_found",
    );
  });
});
