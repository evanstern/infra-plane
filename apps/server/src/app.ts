// The Hono application (T032). createApp wires routes over injected ports so tests can build it
// with the in-memory store, the fake hypervisor and a real OIDC adapter against the fake issuer.
//
// Credentials are tied to their surface (ADR-0013):
//   /api   operator session cookie only; any Authorization header → 401, audited.
//   /mcp   agent key (Bearer) only; a session cookie without a bearer → 401, audited.
import {
  createAgentKeyService,
  createGate,
  createInventoryService,
  createQa,
  createQaReview,
  type Gate,
  type InventoryService,
  type Qa,
} from "@infra-plane/core";
import { Hono } from "hono";
import { agentKeyRoutes } from "./api/agent-keys.js";
import { auditRoutes } from "./api/audit.js";
import { inventoryRoutes } from "./api/inventory.js";
import { planRoutes } from "./api/plans.js";
import { qaRoutes } from "./api/qa.js";
import { vmRoutes } from "./api/snapshots.js";
import { authRoutes } from "./auth/routes.js";
import { createSessionManager, requireCsrf, requireSession } from "./auth/session.js";
import type { AppDeps, AppEnv, AppServices } from "./env.js";
import { notFound, onError, sendError } from "./errors.js";
import { mcpHandler } from "./mcp/server.js";
import { cachedProbe, storeGuard, storeProbe } from "./middleware/store-guard.js";
import { buildQaPorts, type QaPorts } from "./qa-wiring.js";
import { readiness } from "./readiness.js";
import { mountWeb } from "./web.js";

export type { AppDeps, AppEnv, AppServices } from "./env.js";

const HYPERVISOR_PROBE_TIMEOUT_MS = 2000;

const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });

/**
 * The inventory poll and the write gate, wired together: every finished apply refreshes the
 * inventory. Start-up calls this itself so it can run gate.recover() before listening.
 */
export const buildDomainServices = (
  deps: Pick<AppDeps, "config" | "store" | "hypervisor" | "audit" | "clock" | "inventory">,
): { inventory: InventoryService; gate: Gate } => {
  const inventory =
    deps.inventory ?? createInventoryService(deps.hypervisor, { clock: deps.clock });
  const gate = createGate({
    store: deps.store,
    hypervisor: deps.hypervisor,
    audit: deps.audit,
    clock: deps.clock,
    adapter: deps.config.hypervisor.kind,
    planTtlMinutes: deps.config.planTtlMinutes,
    onApplied: () => {
      void inventory.refreshNow().catch(() => undefined);
    },
  });
  return { inventory, gate };
};

/**
 * The cited Q&A operation over the given ports. Start-up builds it once and keeps its `idle`
 * for shutdown, then hands it to createApp; createApp builds its own when none is given.
 */
export const buildQaService = (deps: Pick<AppDeps, "store" | "clock">, qaPorts: QaPorts): Qa =>
  createQa({
    store: deps.store,
    llm: qaPorts.llm,
    sources: qaPorts.sources,
    sourceDeadlineMs: qaPorts.sourceDeadlineMs,
    maxTurns: qaPorts.maxTurns,
    judgeMaxTokens: qaPorts.judgeMaxTokens,
    clock: deps.clock,
    onJudgeError: ({ answerId, code }) =>
      console.error(`level-3 judge stopped: answer ${answerId}, ${code}`),
  });

export const createApp = (deps: AppDeps): Hono<AppEnv> => {
  const domain =
    deps.inventory && deps.gate
      ? { inventory: deps.inventory, gate: deps.gate }
      : buildDomainServices(deps);
  const qaPorts = deps.qa ?? buildQaPorts(deps.config, deps.hypervisor);
  const services: AppServices = {
    ...deps,
    sessions: createSessionManager({
      store: deps.store,
      clock: deps.clock,
      publicUrl: deps.config.publicUrl,
    }),
    agentKeys: createAgentKeyService(deps.store, deps.clock),
    inventory: domain.inventory,
    gate: deps.gate ?? domain.gate,
    qa: qaPorts,
    qaReview: createQaReview(deps.store),
    qaService: deps.qaService ?? buildQaService(deps, qaPorts),
  };
  const storeUp = storeProbe(deps.store, deps.clock);
  // The hypervisor port has no ping; a node listing is the cheapest real read.
  const hypervisorUp = cachedProbe(async () => {
    await withTimeout(deps.hypervisor.listNodes(), HYPERVISOR_PROBE_TIMEOUT_MS);
    return true;
  }, deps.clock);

  const app = new Hono<AppEnv>();
  app.onError(onError);
  app.notFound(notFound);

  app.use("*", async (c, next) => {
    c.set("services", services);
    await next();
  });

  // Liveness: always 200 while the process answers; the body reports each dependency.
  app.get("/healthz", async (c) => {
    const [store, hypervisor] = await Promise.all([storeUp(), hypervisorUp()]);
    return c.json({ ok: store && hypervisor, store, hypervisor });
  });

  // Readiness: probes the model gateway and Akashic; 200 only when every configured one answers.
  // Outside the session and store guards, like /healthz. The body holds check words only.
  const ready = readiness(qaPorts.probes, deps.clock);
  app.get("/readyz", async (c) => {
    const result = await ready();
    return c.json(result, result.ready ? 200 : 503);
  });

  // Everything else needs the record store: sessions, keys and audit all live there.
  const guard = storeGuard(storeUp);
  app.use("*", async (c, next) =>
    c.req.path === "/healthz" || c.req.path === "/readyz" ? next() : guard(c, next),
  );

  app.use("/api/*", async (c, next) => {
    if (c.req.header("authorization") !== undefined) {
      await services.audit.record({
        actor: { kind: "anonymous" },
        surface: "ui",
        tool: `${c.req.method} ${c.req.path}`,
        outcome: "refused",
        reason: "Authorization headers (agent keys) are not accepted on /api",
      });
      return sendError(
        c,
        "unauthenticated",
        "Agent keys are not accepted on /api; sign in as an operator.",
      );
    }
    await next();
  });
  app.use("/api/*", requireSession, requireCsrf());

  app.route("/api/agent-keys", agentKeyRoutes());
  app.route("/api/inventory", inventoryRoutes());
  app.route("/api/plans", planRoutes());
  app.route("/api/qa", qaRoutes());
  app.route("/api/vms", vmRoutes());
  app.route("/api/audit", auditRoutes());
  app.all("/api/*", notFound);

  app.route("/auth", authRoutes());

  app.all("/mcp", mcpHandler);

  // Everything else is the UI (assets, then React Router pages). Mounted last.
  if (deps.web !== false) mountWeb(app, deps.web ?? {});

  return app;
};
