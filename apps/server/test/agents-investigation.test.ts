// Spec 053: the scripted investigator through the real wiring. The fake runtime's tool calls run as
// its own key over the investigator tool set (audited), so a run walks from a runbook search to a
// hypothesis and a proposed plan without any test double in between.
import { runSchema } from "@infra-plane/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";
import { qaFixture } from "./qa-support.js";

let h: Harness;
let cookie = "";
let csrf = "";

const operator = (method: string, path: string, json?: unknown) =>
  h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${cookie}`,
      origin: ORIGIN,
      "x-csrf-token": csrf,
      ...(json === undefined ? {} : { "content-type": "application/json" }),
    },
    body: json === undefined ? null : JSON.stringify(json),
  });

beforeAll(async () => {
  // The docs source holds "Restore runbook"; the script searches for "runbook".
  h = await startHarness({ qa: qaFixture().qa, agentRuntime: "fake" });
  await h.agent.agentRuntimes.ensure("system", {
    name: "demo-investigator",
    kind: "fake",
    role: "investigator",
  });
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

describe("a demo investigation", () => {
  it("loads a runbook, reports a hypothesis twice and proposes a plan", async () => {
    const res = await operator("POST", "/api/agents/investigations", { subject: "vm:9002" });
    expect(res.status).toBe(201);
    const started = runSchema.parse(await res.json());
    expect(started).toMatchObject({
      kind: "investigation",
      subject: "vm:9002",
      contextIds: ["vm:9002"],
    });
    for (let i = 0; i < 12; i++) await h.agent.agentRuns.poll();
    const run = runSchema.parse(
      await (await operator("GET", `/api/agents/runs/${encodeURIComponent(started.id)}`)).json(),
    );
    expect(run.state).toBe("input-required");
    expect(run.hypotheses).toMatchObject([{ id: "h1", state: "supported" }]);
    expect(run.runbooks).toMatchObject([{ id: "docs:runbook", source: "docs" }]);
    expect(run.waitingOnPlanId).toBeTruthy();
    const calls = run.events
      .filter((e) => e.type === "tool.completed")
      .map((e) => (e as { name: string }).name);
    expect(calls).toEqual([
      "find_runbook",
      "get_document",
      "report_hypothesis",
      "report_hypothesis",
      "plan_change",
    ]);
    // Its calls are audited by its own key.
    const mine = (await h.audits()).filter(
      (a) => a.tool === "report_hypothesis" && a.outcome === "succeeded",
    );
    expect(mine).toHaveLength(2);
    expect(mine[0]?.actor).toMatchObject({ kind: "agent" });
  });
});
