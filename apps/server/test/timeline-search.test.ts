// Spec 099 over the real app: a named snapshot plan reads with its name on the Timeline, is found
// by `q` over the API and the list_timeline tool, a name given as `entity` is refused with a hint
// to use `q`, and the assistant on the Timeline view finds the event by the name in its params.
import { qaStreamChunkSchema, type TimelinePage } from "@infra-plane/contracts";
import { verifyChain } from "@infra-plane/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";
import { parseChunks, parseSse, qaFixture, settledAnswer } from "./qa-support.js";

const fixture = qaFixture(
  {
    toolScript: [[{ name: "list_timeline", arguments: { q: "pre-upgrade" } }]],
    answers: [
      {
        match: /Proposed snapshot .{1,3}pre-upgrade/,
        deltas: ["The snapshot pre-upgrade was proposed for demo-web [S1]."],
      },
      { match: /./, deltas: ["NO_SUPPORTED_ANSWER"] },
    ],
  },
  { maxTurns: 20 },
);

let h: Harness;
let cookie: string;
let csrf: string;
let secret: string;

beforeAll(async () => {
  h = await startHarness({ qa: fixture.qa });
  const r = await signIn(h, "operator@example.internal");
  if (!r.cookie) throw new Error("no session cookie");
  cookie = r.cookie;
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
  const made = await api("POST", "/api/agent-keys", { name: "search-test" });
  secret = ((await made.json()) as { secret: string }).secret;
  const plan = await api("POST", "/api/plans", {
    action: "snapshot.create",
    vmid: 9001,
    params: { name: "pre-upgrade" },
  });
  expect(plan.status).toBe(201);
});
afterAll(async () => {
  await h.close();
});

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

let rpcId = 0;
const mcp = async (name: string, args: unknown) => {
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
    result?: { isError?: boolean; structuredContent?: unknown; content: { text?: string }[] };
  };
  return {
    isError: out.result?.isError === true,
    data: out.result?.structuredContent as TimelinePage | undefined,
    text: out.result?.content?.[0]?.text ?? "",
  };
};

describe("timeline search (spec 099)", () => {
  it("names the action and the snapshot in the row, and the operator by name when known", async () => {
    const page = (await (
      await api("GET", "/api/timeline?kind=plan.proposed")
    ).json()) as TimelinePage;
    const row = page.events.find((e) => e.params?.name === "pre-upgrade");
    expect(row?.summary).toMatch(/^Proposed snapshot "pre-upgrade" of /);
    expect(row?.entity).toBe("vm:9001");
    // D5: the identity's name claim is on the new audit entry, and the row carries it.
    expect(row?.actor).toMatchObject({ kind: "operator", name: "Fake Operator" });
    const entry = (await h.audits()).find((a) => a.tool === "plan_change");
    expect(entry?.actor).toMatchObject({ kind: "operator", name: "Fake Operator" });
    expect((await h.audits()).length).toBeGreaterThan(0);
  });

  it("keeps the audit chain verifiable with named and unnamed actors", async () => {
    const entries = await h.audits();
    expect(verifyChain(entries)).toEqual({ intact: true });
  });

  it("shows an agent key's label on its rows", async () => {
    const made = await mcp("plan_change", { action: "vm.reboot", vmid: 9001 });
    expect(made.isError).toBe(false);
    const all = (await (
      await api("GET", "/api/timeline?kind=plan.proposed")
    ).json()) as TimelinePage;
    const agentRow = all.events.find((e) => e.actor.kind === "agent");
    expect(agentRow?.actor).toMatchObject({ kind: "agent", label: "search-test" });
  });

  it("GET /api/timeline?q finds it by a name inside the parameters, case-insensitively", async () => {
    const hit = (await (await api("GET", "/api/timeline?q=PRE-Upgrade")).json()) as TimelinePage;
    expect(hit.events.map((e) => e.kind)).toEqual(["plan.proposed"]);
    expect(hit.searchedTo).toEqual(expect.any(String));
    const miss = (await (await api("GET", "/api/timeline?q=no-such-name")).json()) as TimelinePage;
    expect(miss.events).toEqual([]);
  });

  it("list_timeline takes q, and refuses a name as entity with a hint to use q", async () => {
    const hit = await mcp("list_timeline", { q: "pre-upgrade" });
    expect(hit.isError).toBe(false);
    expect(hit.data?.events).toHaveLength(1);
    const bad = await mcp("list_timeline", { entity: "pre-upgrade" });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain("timeline.invalid_filter");
    expect(bad.text).toMatch(/use q/);
  });

  it("the assistant on the Timeline view finds the event by the name in its parameters", async () => {
    const res = await h.app.request("/api/qa/turns", {
      method: "POST",
      headers: {
        cookie: `ip_session=${cookie}`,
        origin: ORIGIN,
        "x-csrf-token": csrf,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        question: "which change made the pre-upgrade snapshot?",
        profileId: "timeline",
        context: {},
      }),
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    for (const c of parseChunks(text)) expect(qaStreamChunkSchema.safeParse(c).success).toBe(true);
    const chunks = parseChunks(text);
    const tool = chunks.find(
      (c) => c.type === "data-tool" && c.data.state === "succeeded" && c.data.handle === "S1",
    );
    expect(tool).toMatchObject({
      data: { operation: "list_timeline", arguments: { q: "pre-upgrade" }, summary: "1 events" },
    });
    // The answer is grounded on the event the search found: no abstention.
    expect(chunks.some((c) => c.type === "data-abstain")).toBe(false);
    expect(text).toContain("pre-upgrade was proposed");
    await settledAnswer(h, parseSse(text)[0]?.data.answerId);
  });
});
