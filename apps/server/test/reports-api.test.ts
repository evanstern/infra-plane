// Spec 054 T005 over HTTP: the Reports routes, the audit entry per call, the digest.weekly job
// through the scheduler, and the Timeline row a written digest leaves.
import {
  agentReportListSchema,
  agentReportSchema,
  timelinePageSchema,
} from "@infra-plane/contracts";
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
const signInOperator = async (): Promise<Operator> => {
  const r = await signIn(h, "operator@example.internal");
  if (!r.cookie) throw new Error("no session cookie");
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${r.cookie}` },
  });
  return { cookie: r.cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};
const call = (op: Operator, method: string, path: string, json?: unknown, csrf = true) => {
  const headers = new Headers({ cookie: `ip_session=${op.cookie}`, origin: ORIGIN });
  if (csrf) headers.set("x-csrf-token", op.csrf);
  if (json !== undefined) headers.set("content-type", "application/json");
  return h.app.request(path, {
    method,
    headers,
    body: json === undefined ? null : JSON.stringify(json),
  });
};
const enc = encodeURIComponent;
const auditedBy = async (run: () => Promise<unknown>, tool: string) => {
  const before = (await h.audits()).length;
  await run();
  return (await h.audits()).slice(before).filter((e) => e.tool === tool);
};

describe("reports routes", () => {
  it("require an operator session and the CSRF token", async () => {
    expect((await h.app.request("/api/agents/reports")).status).toBe(401);
    const op = await signInOperator();
    expect((await call(op, "POST", "/api/agents/reports", {}, false)).status).toBe(403);
  });

  it("writes now, lists, reads, and leaves one audit entry per call", async () => {
    const op = await signInOperator();
    let id = "";
    const written = await auditedBy(async () => {
      const res = await call(op, "POST", "/api/agents/reports", {});
      expect(res.status).toBe(201);
      const report = agentReportSchema.parse(await res.json());
      id = report.id;
      expect(report.sections.map((s) => s.id)).toEqual([
        "changed",
        "failed",
        "drifted",
        "unverified",
        "health",
      ]);
      expect(report.createdBy.kind).toBe("operator");
      // The harness has no LLM: the facts are the record and a note says why.
      expect(report.model).toBeNull();
      expect(report.note).toContain("no model is configured");
    }, "agent.report.write");
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({
      surface: "ui",
      outcome: "succeeded",
      target: { agentReportId: id },
    });

    const listed = await auditedBy(async () => {
      const list = agentReportListSchema.parse(
        await (await call(op, "GET", "/api/agents/reports")).json(),
      );
      expect(list.reports[0]?.id).toBe(id);
      expect(list.reports[0]?.counts).toHaveLength(5);
    }, "agent.report.list");
    expect(listed).toHaveLength(1);

    const got = await auditedBy(async () => {
      const res = await call(op, "GET", `/api/agents/reports/${enc(id)}`);
      expect(agentReportSchema.parse(await res.json()).id).toBe(id);
    }, "agent.report.get");
    expect(got).toHaveLength(1);
  });

  it("refuses bad input and an unknown id with the shared codes", async () => {
    const op = await signInOperator();
    const bad = await call(op, "POST", "/api/agents/reports", { sections: ["nope"] });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: { code: string } }).error.code).toBe("bad-input");
    expect((await call(op, "GET", "/api/agents/reports?limit=0")).status).toBe(400);
    const missing = await call(
      op,
      "GET",
      `/api/agents/reports/${enc("urn:infra-plane:agent-report:nope")}`,
    );
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as { error: { code: string } }).error.code).toBe("not-found");
  });

  it("shows a written digest on the timeline, and the schedule job writes one as the system", async () => {
    const op = await signInOperator();
    const sched = await call(op, "POST", "/api/schedules", {
      title: "Weekly digest",
      jobKind: "digest.weekly",
      cadence: { kind: "weekly", day: "mon", at: "07:00" },
    });
    expect(sched.status).toBe(201);
    const { id } = (await sched.json()) as { id: string };
    await call(op, "POST", `/api/schedules/${enc(id)}/run`);
    await h.scheduler.idle();
    const runs = (await (await call(op, "GET", `/api/schedules/${enc(id)}/runs`)).json()) as {
      runs: { state: string; summary: string }[];
    };
    expect(runs.runs[0]).toMatchObject({ state: "succeeded" });
    expect(runs.runs[0]?.summary).toContain("digest written");

    const page = timelinePageSchema.parse(
      await (await call(op, "GET", "/api/timeline?kind=report.written")).json(),
    );
    expect(page.events.length).toBeGreaterThanOrEqual(2);
    expect(page.events.every((e) => e.summary === "Weekly digest written")).toBe(true);
    expect(page.events.map((e) => e.actor.kind).sort()).toContain("system");
    const reportId = decodeURIComponent((page.events[0]?.link ?? "").split("/").pop() ?? "");
    expect((await call(op, "GET", `/api/agents/reports/${enc(reportId)}`)).status).toBe(200);
  });
});
