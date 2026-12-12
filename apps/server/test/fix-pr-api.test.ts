// Spec 117 (TASK-57): agent fix pull requests over HTTP and MCP. A key saved with prRepos outside
// the deployment list is refused; an agent key opens a draft pull request through MCP on the fake
// forge; the run page's list and the Timeline show it.

import { runSchema, timelinePageSchema } from "@infra-plane/contracts";
import { createDemoForgeChange } from "@infra-plane/forge-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const REPO = "example/infra";
const forge = createDemoForgeChange();
let h: Harness;
let cookie = "";
let csrf = "";
let rpcId = 0;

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

const mint = async (body: object) => {
  const res = await api("POST", "/api/agent-keys", body);
  return { res, json: (await res.json()) as { secret?: string; key?: { prRepos: string[] } } };
};

const tool = async (secret: string, args: unknown) => {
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
      params: { name: "forge_open_fix_pr", arguments: args },
    }),
  });
  return (await res.json()) as {
    result?: { isError?: boolean; structuredContent?: Record<string, unknown>; content?: unknown };
  };
};

const fix = (title: string, over: Record<string, unknown> = {}) => ({
  repo: REPO,
  kind: "docs",
  title,
  rationale: "The doc names an old image.",
  files: [{ path: `docs/${title.replaceAll(" ", "-")}.md`, content: "Use relay 1.2.3.\n" }],
  ...over,
});

beforeAll(async () => {
  h = await startHarness({
    agentRuntime: "fake",
    capture: { agentPr: { port: forge, repos: [REPO, "example/docs"], dailyMax: 2 } },
  });
  await h.agent.agentRuntimes.ensure("system", { name: "demo-agent", kind: "fake" });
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

describe("agent keys carry prRepos", () => {
  it("refuses a repository outside the deployment list and keeps one inside", async () => {
    const bad = await mint({ name: "outside", prRepos: ["example/elsewhere"] });
    expect(bad.res.status).toBe(400);
    expect(JSON.stringify(bad.json)).toContain("example/elsewhere");
    const ok = await mint({ name: "inside", prRepos: [REPO] });
    expect(ok.res.status).toBe(201);
    expect(ok.json.key?.prRepos).toEqual([REPO]);
    const list = (await (await api("GET", "/api/agent-keys")).json()) as {
      keys: { name: string; prRepos: string[] }[];
    };
    expect(list.keys.find((k) => k.name === "inside")?.prRepos).toEqual([REPO]);
  });
});

describe("forge_open_fix_pr over MCP", () => {
  it("opens a draft pull request, shown on the run page list and the Timeline", async () => {
    const started = await api("POST", "/api/agents/runs", { task: "Check the relay docs" });
    const run = runSchema.parse(await started.json());
    const { json } = await mint({ name: "fixer" });
    const out = await tool(json.secret ?? "", fix("Pin relay in docs", { runId: run.id }));
    expect(out.result?.isError).toBeFalsy();
    expect(out.result?.structuredContent).toMatchObject({ repo: REPO, runId: run.id });
    const opened = forge.pullRequests().at(-1);
    expect(opened?.draft).toBe(true);
    expect(opened?.title).toBe("[agent] Pin relay in docs");

    const prs = (await (
      await api("GET", `/api/agents/runs/${encodeURIComponent(run.id)}/pull-requests`)
    ).json()) as {
      pullRequests: { title: string; repo: string; kind: string; url: string }[];
    };
    expect(prs.pullRequests).toHaveLength(1);
    expect(prs.pullRequests[0]).toMatchObject({
      title: "Pin relay in docs",
      repo: REPO,
      kind: "docs",
    });
    expect((await api("GET", "/api/agents/runs/missing/pull-requests")).status).toBe(404);

    const tl = timelinePageSchema.parse(
      await (await api("GET", "/api/timeline?kind=fix-pr.opened")).json(),
    );
    expect(tl.events).toHaveLength(1);
    expect(tl.events[0]).toMatchObject({ kind: "fix-pr.opened", actor: { kind: "agent" } });
    expect(tl.events[0]?.summary).toContain("Pin relay in docs");
  });

  it("refuses over the daily cap and outside the key's prRepos", async () => {
    const { json } = await mint({ name: "narrow", prRepos: [REPO] });
    const secret = json.secret ?? "";
    expect((await tool(secret, fix("Narrow one", { repo: "example/docs" }))).result?.isError).toBe(
      true,
    );
    expect((await tool(secret, fix("Narrow two"))).result?.isError).toBeFalsy();
    expect((await tool(secret, fix("Narrow three"))).result?.isError).toBeFalsy();
    const capped = await tool(secret, fix("Narrow four"));
    expect(capped.result?.isError).toBe(true);
    expect(JSON.stringify(capped.result)).toContain("rate-limited");
  });
});
