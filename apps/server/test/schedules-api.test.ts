// TASK-38 T005, spec 047 over HTTP: the schedule routes, CSRF, contract schemas, exactly one audit
// entry per call, bad input, and the ticker toggle of the harness.
import {
  scheduleDeleteResponseSchema,
  scheduleListSchema,
  scheduleRunSchema,
  scheduleRunsPageSchema,
  scheduleSchema,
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

const call = (
  op: Operator,
  path: string,
  init: RequestInit & { json?: unknown; csrf?: boolean } = {},
) => {
  const headers = new Headers(init.headers);
  headers.set("cookie", `ip_session=${op.cookie}`);
  headers.set("origin", ORIGIN);
  if (init.csrf !== false) headers.set("x-csrf-token", op.csrf);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set("content-type", "application/json");
    body = JSON.stringify(init.json);
  }
  return h.app.request(path, { ...init, headers, body: body ?? null });
};

const auditedBy = async (run: () => Promise<unknown>, tool: string) => {
  const before = (await h.audits()).length;
  await run();
  return (await h.audits()).slice(before).filter((e) => e.tool === tool);
};

const body = {
  title: "Check sources every 15 minutes",
  jobKind: "sources.check",
  cadence: { kind: "every", n: 15, unit: "minutes" },
};
const enc = encodeURIComponent;

describe("schedule routes", () => {
  it("require a session, and refuse agent keys on /api", async () => {
    expect((await h.app.request("/api/schedules")).status).toBe(401);
    const res = await h.app.request("/api/schedules", {
      method: "POST",
      headers: { authorization: "Bearer ip_agent_nope", "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    expect(res.status).toBe(401);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("unauthenticated");
  });

  it("a write without the CSRF token is refused", async () => {
    const op = await signInOperator();
    expect(
      (await call(op, "/api/schedules", { method: "POST", json: body, csrf: false })).status,
    ).toBe(403);
  });

  it("creates, reads, lists, runs, pauses, resumes, edits and deletes, one audit entry each", async () => {
    const op = await signInOperator();
    let id = "";

    const created = await auditedBy(async () => {
      const res = await call(op, "/api/schedules", { method: "POST", json: body });
      expect(res.status).toBe(201);
      const s = scheduleSchema.parse(await res.json());
      id = s.id;
      expect(s).toMatchObject({
        title: body.title,
        enabled: true,
        cadenceText: "Every 15 minutes",
        lastRun: null,
      });
    }, "schedule.create");
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      surface: "ui",
      outcome: "succeeded",
      target: { scheduleId: id },
    });
    expect(created[0]?.actor.kind).toBe("operator");

    const list = scheduleListSchema.parse(await (await call(op, "/api/schedules")).json());
    expect(list.schedules.map((s) => s.id)).toEqual([id]);
    expect(list.jobKinds.map((k) => k.id)).toContain("sources.check");
    scheduleSchema.parse(await (await call(op, `/api/schedules/${enc(id)}`)).json());

    const ran = await auditedBy(async () => {
      const res = await call(op, `/api/schedules/${enc(id)}/run`, { method: "POST" });
      expect(res.status).toBe(200);
      const run = scheduleRunSchema.parse(await res.json());
      // The started run comes back at once; the job ends in the background.
      expect(run).toMatchObject({ state: "running", trigger: "manual", scheduleId: id });
      await h.scheduler.idle();
      const finished = scheduleRunsPageSchema.parse(
        await (await call(op, `/api/schedules/${enc(id)}/runs?limit=1`)).json(),
      ).runs[0];
      expect(finished).toMatchObject({ id: run.id, state: "succeeded" });
      expect(finished?.summary).toMatch(/^\d+ of \d+ sources answered$/);
      expect(JSON.stringify(finished?.rows)).not.toMatch(/https?:|localhost/);
    }, "schedule.run_now");
    expect(ran).toHaveLength(1);

    const page = scheduleRunsPageSchema.parse(
      await (await call(op, `/api/schedules/${enc(id)}/runs?limit=1`)).json(),
    );
    expect(page.runs).toHaveLength(1);
    expect((await call(op, `/api/schedules/${enc(id)}/runs?limit=0`)).status).toBe(400);

    const paused = scheduleSchema.parse(
      await (await call(op, `/api/schedules/${enc(id)}/pause`, { method: "POST" })).json(),
    );
    expect(paused.enabled).toBe(false);
    expect(paused.lastRun?.state).toBe("succeeded");
    const resumed = scheduleSchema.parse(
      await (await call(op, `/api/schedules/${enc(id)}/resume`, { method: "POST" })).json(),
    );
    expect(resumed.enabled).toBe(true);

    const patched = scheduleSchema.parse(
      await (
        await call(op, `/api/schedules/${enc(id)}`, {
          method: "PATCH",
          json: { title: "Renamed", cadence: { kind: "daily", at: "06:30" } },
        })
      ).json(),
    );
    expect(patched).toMatchObject({ title: "Renamed", cadenceText: "Daily at 06:30" });

    const deleted = await auditedBy(async () => {
      const res = await call(op, `/api/schedules/${enc(id)}`, { method: "DELETE" });
      expect(res.status).toBe(200);
      expect(scheduleDeleteResponseSchema.parse(await res.json())).toEqual({ deleted: true, id });
    }, "schedule.delete");
    expect(deleted).toHaveLength(1);
    expect((await call(op, `/api/schedules/${enc(id)}`)).status).toBe(404);
    // Past runs stay readable after the delete.
    const after = scheduleRunsPageSchema.parse(
      await (await call(op, `/api/schedules/${enc(id)}/runs`)).json(),
    );
    expect(after.runs).toHaveLength(1);

    // Each write (not run now, not a read) is one Timeline event through the audit source.
    const timeline = (await (
      await call(op, "/api/timeline?kind=schedule.change&limit=100")
    ).json()) as {
      events: { kind: string; summary: string }[];
    };
    expect(timeline.events.map((e) => e.summary).sort()).toEqual([
      "Changed schedule Renamed",
      "Created schedule Check sources every 15 minutes",
      "Deleted a schedule",
      "Paused a schedule",
      "Resumed a schedule",
    ]);
  });

  it("answers bad input with bad-input and an unknown id with not-found, each audited as refused", async () => {
    const op = await signInOperator();
    const code = async (res: Response) =>
      ((await res.json()) as { error: { code: string } }).error.code;
    for (const bad of [
      { ...body, cadence: { kind: "every", n: 4, unit: "minutes" } },
      { ...body, jobKind: "no.such" },
      { ...body, input: { extra: 1 } },
      { ...body, title: "" },
      { title: "x" },
    ]) {
      const entries = await auditedBy(async () => {
        const res = await call(op, "/api/schedules", { method: "POST", json: bad });
        expect(res.status).toBe(400);
        expect(await code(res)).toBe("bad-input");
      }, "schedule.create");
      expect(entries.map((e) => e.outcome)).toEqual(["refused"]);
    }
    const missing = `/api/schedules/${enc("urn:infra-plane:schedule:none")}`;
    expect((await call(op, missing)).status).toBe(404);
    expect((await call(op, `${missing}/pause`, { method: "POST" })).status).toBe(404);
    expect((await call(op, `${missing}/runs`)).status).toBe(404);
  });

  it("a finished run reaches the Timeline as a schedule.run event", async () => {
    const op = await signInOperator();
    const created = (await (
      await call(op, "/api/schedules", { method: "POST", json: body })
    ).json()) as {
      id: string;
    };
    await call(op, `/api/schedules/${enc(created.id)}/run`, { method: "POST" });
    const page = (await (await call(op, "/api/timeline?kind=schedule.run")).json()) as {
      events: { kind: string; link: string; source: string; outcome: string | null }[];
      unreachable: string[];
    };
    const mine = page.events.filter((e) => e.link === `/agents#schedule-${created.id}`);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ kind: "schedule.run", source: "schedule-runs", outcome: "ok" });
    expect(page.unreachable).toEqual([]);
  });
});
