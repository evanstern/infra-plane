// Agent runtimes and runs (spec 052). Operator session only; mounted under /api, so requireSession
// and requireCsrf already ran. Every call is audited once by `audited`; the runtime's agent key
// secret reaches the operator in the add response and never the audit log. Nothing here approves
// a plan: approval stays on the plan page (R5).
//
// GET  /api/agents/runtimes               → { runtimes, kinds }
// POST /api/agents/runtimes { name, kind, baseUrl?, apiKeyEnv? } → 201 { runtime, secret, mcpUrl }
// POST /api/agents/runtimes/:id/revoke    → { runtime }
// POST /api/agents/runtimes/:id/check     → { ok, status, detail }   (spec 079 D4)
// GET  /api/agents/runs ?state&cursor     → { runs, nextCursor }
// POST /api/agents/runs { task, runtimeId?, contextIds?, idempotencyKey? } → 201 RunView
// POST /api/agents/investigations { subject, runtimeId? } → 201 RunView (the open one when there is)
// GET  /api/agents/runs/:id               → RunView
// POST /api/agents/runs/:id/cancel        → RunView
// GET  /api/agents/runs/:id/pull-requests → { pullRequests }   (fix pull requests of the run, spec 117 D10)
// GET  /api/agents/reports ?limit&cursor  → { reports, nextCursor }   (agent.report.list)
// GET  /api/agents/reports/:id            → AgentReportView            (agent.report.get)
// POST /api/agents/reports { sections? }  → 201 AgentReportView        (agent.report.write; the
//      last seven days, written now. The schedule's job writes the same report on its cadence.)

import {
  type AgentReportList,
  type AgentReportView,
  type AgentRuntimeCheck,
  type AgentRuntimeList,
  addAgentRuntimeRequestSchema,
  agentRuntimeIdParamSchema,
  type CreatedAgentRuntime,
  type DeepReadonly,
  REPORTS_LIMIT_DEFAULT,
  type RevokedAgentRuntime,
  type RunList,
  type RunPullRequestList,
  type RunView,
  reportIdParamSchema,
  reportListQuerySchema,
  runIdParamSchema,
  runListQuerySchema,
  startInvestigationRequestSchema,
  startRunRequestSchema,
  writeReportRequestSchema,
} from "@infra-plane/contracts";
import {
  agentReportListView,
  agentReportView,
  agentRuntimeView,
  filterAgentRuns,
  GateError,
  investigateSubject,
  listRunPullRequests,
  runSummaryView,
  runView,
} from "@infra-plane/core";
import { Hono } from "hono";
import { allowOf } from "../auth/authorize.js";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { asRecord, parseInput, readBody } from "./input.js";

export const agentRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/runtimes", (c) =>
    audited(c, "agent.runtime.list", {}, async () => {
      const { agentRuntimes } = c.get("services");
      const runtimes = await agentRuntimes.list();
      // What each adapter can do (spec 079 D4); null for a revoked runtime or one that cannot be built.
      const views = await Promise.all(
        runtimes.map(async (r) => ({
          ...agentRuntimeView(r),
          capabilities: r.revokedAt === null ? await agentRuntimes.capabilities(r.id) : null,
        })),
      );
      return c.json({
        runtimes: views,
        kinds: agentRuntimes.kinds(),
      } as DeepReadonly<AgentRuntimeList>);
    }),
  );

  r.post("/runtimes", async (c) => {
    const raw = await readBody(c);
    const b = asRecord(raw);
    return audited(
      c,
      "agent.runtime.add",
      // The key's secret is not an argument; only the name of the variable that holds the
      // runtime's own key is recorded.
      {
        args: {
          name: b.name,
          kind: b.kind,
          role: b.role,
          baseUrl: b.baseUrl,
          apiKeyEnv: b.apiKeyEnv,
        },
      },
      async (_actor, produced) => {
        const input = parseInput(addAgentRuntimeRequestSchema, raw);
        const { agentRuntimes, config } = c.get("services");
        const { runtime, secret } = await agentRuntimes.add(c.get("session").subject, input);
        produced.target = { agentRuntimeId: runtime.id, agentKeyId: runtime.keyId };
        return c.json(
          {
            runtime: agentRuntimeView(runtime),
            secret,
            mcpUrl: `${config.publicUrl}/mcp`,
          } as DeepReadonly<CreatedAgentRuntime>,
          201,
        );
      },
    );
  });

  r.post("/runtimes/:id/revoke", (c) => {
    const id = c.req.param("id");
    return audited(c, "agent.runtime.revoke", { target: { agentRuntimeId: id } }, async () => {
      parseInput(agentRuntimeIdParamSchema, c.req.param());
      const runtime = await c.get("services").agentRuntimes.revoke(id);
      if (!runtime) throw new GateError("not-found", "no such agent runtime");
      return c.json({ runtime: agentRuntimeView(runtime) } as DeepReadonly<RevokedAgentRuntime>);
    });
  });

  // A cheap read on the runtime (spec 079 D4). The answer names a port code and fixed text; the
  // runtime's key never reaches it.
  r.post("/runtimes/:id/check", (c) => {
    const id = c.req.param("id");
    return audited(c, "agent.runtime.check", { target: { agentRuntimeId: id } }, async () => {
      parseInput(agentRuntimeIdParamSchema, c.req.param());
      const out = await c.get("services").agentRuntimes.check(id);
      if (!out) throw new GateError("not-found", "no such agent runtime");
      return c.json(out satisfies DeepReadonly<AgentRuntimeCheck>);
    });
  });

  r.get("/runs", (c) => {
    const q = c.req.query();
    return audited(c, "agent.run.list", { args: q }, async () => {
      const query = parseInput(runListQuerySchema, q);
      const page = await c.get("services").agentRuns.list({
        ...(query.state ? { state: query.state } : {}),
        ...(query.cursor ? { cursor: query.cursor } : {}),
      });
      return c.json({
        runs: await filterAgentRuns(page.items.map(runSummaryView), allowOf(c)),
        nextCursor: page.nextCursor,
      } as DeepReadonly<RunList>);
    });
  });

  r.post("/runs", async (c) => {
    const raw = await readBody(c);
    const b = asRecord(raw);
    return audited(
      c,
      "agent.run.start",
      {
        args: {
          runtimeId: b.runtimeId,
          task: b.task,
          contextIds: b.contextIds,
          idempotencyKey: b.idempotencyKey,
        },
      },
      async (actor, produced) => {
        const input = parseInput(startRunRequestSchema, raw);
        const run = await c.get("services").agentRuns.start(actor, input);
        produced.target = { agentRunId: run.id, agentRuntimeId: run.runtimeId };
        return c.json(runView(run) satisfies DeepReadonly<RunView>, 201);
      },
    );
  });

  r.post("/investigations", async (c) => {
    const raw = await readBody(c);
    const b = asRecord(raw);
    return audited(
      c,
      "agent.investigation.start",
      { args: { subject: b.subject, runtimeId: b.runtimeId } },
      async (actor, produced) => {
        const input = parseInput(startInvestigationRequestSchema, raw);
        const { agentRuns, inbox } = c.get("services");
        const run = await investigateSubject({ agentRuns, inbox }, actor, input);
        produced.target = {
          agentRunId: run.id,
          agentRuntimeId: run.runtimeId,
          subject: input.subject,
        };
        return c.json(runView(run) satisfies DeepReadonly<RunView>, 201);
      },
    );
  });

  r.get("/runs/:id", (c) => {
    const id = c.req.param("id");
    return audited(c, "agent.run.get", { target: { agentRunId: id } }, async () => {
      parseInput(runIdParamSchema, c.req.param());
      return c.json(
        runView(await c.get("services").agentRuns.get(id)) satisfies DeepReadonly<RunView>,
      );
    });
  });

  r.get("/runs/:id/pull-requests", (c) => {
    const id = c.req.param("id");
    return audited(c, "agent.run.pull_requests", { target: { agentRunId: id } }, async () => {
      parseInput(runIdParamSchema, c.req.param());
      const services = c.get("services");
      // 404 for an unknown run, as the run itself would.
      await services.agentRuns.get(id);
      return c.json({
        pullRequests: await listRunPullRequests(services.store, id),
      } satisfies DeepReadonly<RunPullRequestList>);
    });
  });

  r.post("/runs/:id/cancel", (c) => {
    const id = c.req.param("id");
    return audited(c, "agent.run.cancel", { target: { agentRunId: id } }, async (actor) => {
      parseInput(runIdParamSchema, c.req.param());
      const run = await c.get("services").agentRuns.cancel(actor, id);
      return c.json(runView(run) satisfies DeepReadonly<RunView>);
    });
  });

  r.get("/reports", (c) => {
    const q = c.req.query();
    return audited(c, "agent.report.list", { args: q }, async () => {
      const query = parseInput(reportListQuerySchema, q);
      const page = await c.get("services").reports.list({
        limit: query.limit ?? REPORTS_LIMIT_DEFAULT,
        ...(query.cursor ? { cursor: query.cursor } : {}),
      });
      return c.json(agentReportListView(page) satisfies AgentReportList);
    });
  });

  r.post("/reports", async (c) => {
    const raw = await readBody(c);
    return audited(c, "agent.report.write", { args: asRecord(raw) }, async (actor, produced) => {
      const input = parseInput(writeReportRequestSchema, raw);
      const report = await c.get("services").reports.writeDigest(actor, {
        ...(input.sections ? { sections: input.sections } : {}),
      });
      produced.target = { agentReportId: report.id };
      return c.json(agentReportView(report) satisfies AgentReportView, 201);
    });
  });

  r.get("/reports/:id", (c) => {
    const id = c.req.param("id");
    return audited(c, "agent.report.get", { target: { agentReportId: id } }, async () => {
      parseInput(reportIdParamSchema, c.req.param());
      return c.json(
        agentReportView(await c.get("services").reports.get(id)) satisfies AgentReportView,
      );
    });
  });

  return r;
};
