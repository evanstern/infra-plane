// Spec 058 T009: deploys over HTTP and MCP with the fake runner and the fake desired-state source:
// plan, approve, apply and history through /api, the deploy.failed Inbox item, the Timeline events
// and list_deploys over MCP. No process runs and no host is contacted.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deploysResponseSchema, inboxListSchema, planSchema } from "@infra-plane/contracts";
import { createDeployRunners } from "@infra-plane/core";
import { createFakeDeployRunner } from "@infra-plane/deploy-fake";
import { createFakeDesiredState } from "@infra-plane/desired-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

// The base golden is taken with a document source, so it lists the knowledge tools (spec 120); this harness has none.
const NO_KNOWLEDGE = (t: { name: string }): boolean =>
  t.name !== "knowledge_search" && t.name !== "knowledge_fetch";

const enc = encodeURIComponent;
const HOST = "docker-example-01";
const GOLDEN = join(
  dirname(fileURLToPath(import.meta.url)),
  "fixtures/mcp-tools-list.deploys.golden.json",
);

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
const mintKey = async (h: Harness, op: Operator): Promise<string> => {
  const res = await api(h, op, "POST", "/api/agent-keys", { name: "deploy-tools" });
  return ((await res.json()) as { secret: string }).secret;
};
let rpcId = 0;
const rpc = async (h: Harness, secret: string, method: string, params: unknown) => {
  const res = await h.app.request("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${secret}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
  return (await res.json()) as { result?: Record<string, unknown> };
};

const compose = (tag: string) =>
  `services:\n  web:\n    image: registry.example.internal/shop/web:${tag}\n`;
const desired = () =>
  createFakeDesiredState({
    id: "repo",
    stacks: [
      { host: HOST, stack: "shop", units: [{ name: "web", image: "x" }] },
      { host: HOST, stack: "blog", units: [{ name: "web", image: "y" }] },
    ],
    revisions: {
      [`${HOST}/shop`]: [
        { revision: "rev-1", files: [{ path: "shop/compose.yaml", content: compose("1") }] },
        { revision: "rev-2", files: [{ path: "shop/compose.yaml", content: compose("2") }] },
      ],
      [`${HOST}/blog`]: [
        { revision: "b-1", files: [{ path: "blog/compose.yaml", content: compose("1") }] },
      ],
    },
  });

const deployFixture = () => {
  const ok = createFakeDeployRunner({ id: "fake-ok" });
  const bad = createFakeDeployRunner({ id: "fake-bad" });
  bad.failDeploys("the web service did not become healthy");
  return {
    ok,
    bad,
    deploy: {
      runners: createDeployRunners([
        { runner: ok, stacks: [`${HOST}/shop`] },
        { runner: bad, stacks: [`${HOST}/blog`] },
      ]),
      desired: [desired()],
    },
  };
};

const planOf = async (
  h: Harness,
  op: Operator,
  host: string,
  stack: string,
  action: string,
  revision?: string,
) => {
  const res = await api(h, op, "POST", "/api/plans", {
    action,
    host,
    stack,
    ...(revision ? { params: { revision } } : {}),
  });
  return res;
};
const runPlan = async (
  h: Harness,
  op: Operator,
  host: string,
  stack: string,
  action = "stack.deploy",
  revision?: string,
) => {
  const created = await planOf(h, op, host, stack, action, revision);
  expect(created.status).toBe(201);
  const p = planSchema.parse(await created.json());
  const approved = await api(h, op, "POST", `/api/plans/${enc(p.id)}/approve`, {
    planVersion: p.version,
  });
  expect(approved.status).toBe(200);
  const applied = await api(h, op, "POST", `/api/plans/${enc(p.id)}/apply`, { waitSec: 20 });
  expect(applied.status).toBe(200);
  await h.gate.idle();
  return planSchema.parse(await (await api(h, op, "GET", `/api/plans/${enc(p.id)}`)).json());
};

describe("deploys over HTTP with the fake runner", () => {
  let h: Harness;
  let op: Operator;
  beforeAll(async () => {
    h = await startHarness({ deploy: deployFixture().deploy });
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });

  const list = async (stack: string) => {
    const res = await api(h, op, "GET", `/api/deploys?stack=${enc(stack)}`);
    expect(res.status).toBe(200);
    return deploysResponseSchema.parse(await res.json());
  };

  it("before any deploy: an empty history, the runner and the declared revision", async () => {
    expect(await list(`${HOST}/shop`)).toEqual({
      deploys: [],
      runner: { id: "fake-ok", kind: "fake", previews: ["compose-diff", "check-diff"] },
      declaredRevision: "rev-2",
      history: true,
    });
    expect((await list(`${HOST}/nothing`)).runner).toBeNull();
  });

  it("a stack plan carries the revision pair, the previews and the command, then streams on apply", async () => {
    const created = await planOf(h, op, HOST, "shop", "stack.deploy");
    expect(created.status).toBe(201);
    const p = planSchema.parse(await created.json());
    expect(p.target).toMatchObject({ kind: "stack", host: HOST, stack: "shop", revision: "rev-2" });
    expect(p.previews?.map((x) => x.kind)).toEqual(["compose-diff", "check-diff"]);
    const detail = (await (await api(h, op, "GET", `/api/plans/${enc(p.id)}`)).json()) as {
      rawChange: { command?: string };
    };
    expect(detail.rawChange.command).toContain("fake-ok");
    await api(h, op, "POST", `/api/plans/${enc(p.id)}/approve`, { planVersion: p.version });
    await api(h, op, "POST", `/api/plans/${enc(p.id)}/apply`, { waitSec: 20 });
    await h.gate.idle();
    const log = await api(h, op, "GET", `/api/plans/${enc(p.id)}/log`);
    const text = await log.text();
    expect(text).toContain("TASK [pull images]");
    expect(text).toContain("event: end");
  });

  it("the deploy is recorded and listed, audited", async () => {
    const body = await list(`${HOST}/shop`);
    expect(body.deploys).toMatchObject([
      {
        revision: "rev-2",
        previousRevision: null,
        kind: "deploy",
        outcome: "succeeded",
        runnerId: "fake-ok",
      },
    ]);
    expect(body.deploys[0]?.lastEvents.length).toBeGreaterThan(0);
    expect((await h.audits()).filter((a) => a.tool === "deploys.list").at(-1)?.outcome).toBe(
      "succeeded",
    );
  });

  it("deploying the revision that runs is refused as up to date", async () => {
    const res = await planOf(h, op, HOST, "shop", "stack.deploy");
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "deploy.up_to_date",
    );
  });

  it("a rollback is a plan to an earlier revision; applying it records a rollback", async () => {
    // rev-1 was never deployed: refused.
    expect((await planOf(h, op, HOST, "shop", "stack.rollback", "rev-1")).status).toBe(422);
    // Deploy rev-1 explicitly, then rev-2 again, then roll back to rev-1.
    const first = await runPlan(h, op, HOST, "shop", "stack.deploy", "rev-1");
    expect(first.outcome).toBe("succeeded");
    await runPlan(h, op, HOST, "shop", "stack.deploy", "rev-2");
    const rolled = await runPlan(h, op, HOST, "shop", "stack.rollback", "rev-1");
    expect(rolled.outcome).toBe("succeeded");
    const body = await list(`${HOST}/shop`);
    expect(body.deploys.map((d) => [d.revision, d.kind])).toEqual([
      ["rev-1", "rollback"],
      ["rev-2", "deploy"],
      ["rev-1", "deploy"],
      ["rev-2", "deploy"],
    ]);
  });

  it("a failed deploy is recorded failed and puts deploy.failed in the Inbox and the Timeline", async () => {
    const done = await runPlan(h, op, HOST, "blog");
    expect(done.outcome).toBe("failed");
    expect((await list(`${HOST}/blog`)).deploys[0]).toMatchObject({ outcome: "failed" });
    const inbox = inboxListSchema.parse(await (await api(h, op, "GET", "/api/inbox")).json());
    const item = inbox.groups.flatMap((g) => g.items).find((i) => i.kind === "deploy.failed");
    expect(item?.title).toContain("blog");
    const timeline = (await (await api(h, op, "GET", "/api/timeline?limit=100")).json()) as {
      events: { kind: string }[];
    };
    const kinds = timeline.events.map((e) => e.kind);
    expect(kinds).toContain("deploy.failed");
    expect(kinds).toContain("deploy.succeeded");
  });

  it("a stack that is not <host>/<stack> is 400 deploy.bad_entity, audited as refused", async () => {
    for (const bad of ["shop", "a/b/c", "/shop", "host/"]) {
      const res = await api(h, op, "GET", `/api/deploys?stack=${enc(bad)}`);
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
        "deploy.bad_entity",
      );
    }
    expect((await h.audits()).filter((a) => a.tool === "deploys.list").at(-1)?.outcome).toBe(
      "refused",
    );
    expect((await api(h, op, "GET", "/api/deploys")).status).toBe(400);
  });

  it("a stack no runner serves cannot be planned", async () => {
    const res = await planOf(h, op, HOST, "unserved", "stack.deploy");
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("deploy.no_runner");
  });

  it("list_deploys is offered over MCP and answers, audited with the key", async () => {
    const secret = await mintKey(h, op);
    const tools = (await rpc(h, secret, "tools/list", {})).result?.tools as { name: string }[];
    expect(tools.map((t) => t.name)).toContain("list_deploys");
    const out = await rpc(h, secret, "tools/call", {
      name: "list_deploys",
      arguments: { host: HOST, stack: "shop" },
    });
    const r = out.result as {
      isError?: boolean;
      structuredContent?: { deploys: { revision: string }[] };
    };
    expect(r.isError).not.toBe(true);
    expect(r.structuredContent?.deploys[0]?.revision).toBe("rev-1");
    expect((await h.audits()).filter((a) => a.tool === "list_deploys").at(-1)).toMatchObject({
      outcome: "succeeded",
      surface: "mcp",
    });
  });

  it("an agent may plan a deploy through plan_change; only an operator applies it", async () => {
    const secret = await mintKey(h, op);
    const out = await rpc(h, secret, "tools/call", {
      name: "plan_change",
      arguments: {
        action: "stack.deploy",
        host: HOST,
        stack: "shop",
        params: { revision: "rev-2" },
      },
    });
    const r = out.result as { isError?: boolean; structuredContent?: { id: string } };
    expect(r.isError).not.toBe(true);
    const planId = r.structuredContent?.id ?? "";
    const apply = await rpc(h, secret, "tools/call", {
      name: "apply_change",
      arguments: { planId },
    });
    expect((apply.result as { isError?: boolean }).isError).toBe(true);
  });
});

describe("deploys without a runner", () => {
  let h: Harness;
  let op: Operator;
  beforeAll(async () => {
    h = await startHarness();
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });

  it("answers an empty history and no runner", async () => {
    const res = await api(h, op, "GET", `/api/deploys?stack=${enc(`${HOST}/shop`)}`);
    expect(deploysResponseSchema.parse(await res.json())).toEqual({
      deploys: [],
      runner: null,
      declaredRevision: null,
      history: null,
    });
  });

  it("refuses a stack plan as unsupported and does not offer list_deploys over MCP", async () => {
    const res = await planOf(h, op, HOST, "shop", "stack.deploy");
    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("unsupported");
    const secret = await mintKey(h, op);
    const tools = (await rpc(h, secret, "tools/list", {})).result?.tools as { name: string }[];
    expect(tools.map((t) => t.name)).not.toContain("list_deploys");
  });
});

describe("tools/list golden with deploy runners", () => {
  let h: Harness;
  let secret = "";
  beforeAll(async () => {
    h = await startHarness({ deploy: deployFixture().deploy });
    secret = await mintKey(h, await operatorOf(h));
  });
  afterAll(async () => {
    await h.close();
  });

  it("adds list_deploys and nothing else to the default tool list", async () => {
    const tools = (await rpc(h, secret, "tools/list", {})).result?.tools as { name: string }[];
    const text = `${JSON.stringify(tools, null, 2)}\n`;
    if (process.env.UPDATE_GOLDEN === "1") writeFileSync(GOLDEN, text);
    expect(JSON.parse(text)).toEqual(JSON.parse(readFileSync(GOLDEN, "utf8")));
    const base = (
      JSON.parse(readFileSync(join(dirname(GOLDEN), "mcp-tools-list.golden.json"), "utf8")) as {
        name: string;
      }[]
    ).filter(NO_KNOWLEDGE);
    expect(tools.map((t) => t.name).filter((n) => n !== "list_deploys")).toEqual(
      base.map((t) => t.name),
    );
  });
});
