// The Hono application (T032). createApp wires routes over injected ports so tests can build it
// with the in-memory store, the fake hypervisor and a real OIDC adapter against the fake issuer.
//
// Credentials are tied to their surface (ADR-0013):
//   /api   operator session cookie only; any Authorization header → 401, audited.
//   /mcp   agent key (Bearer) only; a session cookie without a bearer → 401, audited.

import {
  type ApiServices,
  createApiApp,
  createAuthApp,
  createSessionManager,
  notFound,
  onError,
  SESSION_COOKIE,
} from "@infra-plane/api";
import {
  type BackupService,
  type CatalogService,
  CHAT_BASE_TOOL_SET,
  type CoverageService,
  createAgentKeyService,
  createAuditEventSource,
  createBackupEventSource,
  createDocumentService,
  createGate,
  createInboxService,
  createInventoryService,
  createQa,
  createQaConfirmations,
  createQaReview,
  createScheduleEventSource,
  createTimelineService,
  type Gate,
  type HealthService,
  type HygieneService,
  type InventoryService,
  type LogService,
  type OperationServices,
  operationRegistry,
  type Qa,
  type RuntimeInventoryService,
} from "@infra-plane/core";
import { createMcpHandler, type McpServices } from "@infra-plane/mcp";
import { Hono } from "hono";
import { buildAgentServices } from "./agent-runtime-wiring.js";
import { buildBackupService } from "./backups-wiring.js";
import { buildCatalog, buildCoverage } from "./catalog-wiring.js";
import type { AppDeps, AppEnv, AppServices } from "./env.js";
import { buildHealth } from "./health-wiring.js";
import { buildHygiene } from "./hygiene-wiring.js";
import { buildLogs, withLogsSource } from "./logs-wiring.js";
import { cachedProbe, storeGuard, storeProbe } from "./middleware/store-guard.js";
import { buildQaPorts, type QaPorts } from "./qa-wiring.js";
import { readiness } from "./readiness.js";
import { buildRuntime } from "./runtime-wiring.js";
import { buildScheduler } from "./scheduler-wiring.js";
import { mountWeb } from "./web.js";

export type { AppDeps, AppEnv, AppServices } from "./env.js";

// FR-004: each surface declares the services it needs; the composition root's services object
// must satisfy both. A member either surface reads that AppServices lacks fails the build here.
type Assert<T extends true> = T;
export type AppServicesSatisfiesApi = Assert<AppServices extends ApiServices ? true : false>;
export type AppServicesSatisfiesMcp = Assert<AppServices extends McpServices ? true : false>;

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
  deps: Pick<
    AppDeps,
    "config" | "store" | "hypervisor" | "audit" | "clock" | "inventory" | "runtime" | "health"
  >,
): {
  inventory: InventoryService;
  gate: Gate;
  backups: BackupService;
  /** Null when no runtime is configured. Start-up starts and stops it. */
  runtime: RuntimeInventoryService | null;
  /** Null when no health source and no runtime is configured. Start-up starts and stops it. */
  health: HealthService | null;
} => {
  const runtime =
    deps.runtime ?? buildRuntime(deps.config, { clock: deps.clock })?.inventory ?? null;
  const inventory =
    deps.inventory ?? createInventoryService(deps.hypervisor, { clock: deps.clock });
  const health =
    deps.health ??
    buildHealth(deps.config, {
      clock: deps.clock,
      vms: inventory,
      ...(runtime ? { runtime } : {}),
    })?.service ??
    null;
  const backups = buildBackupService({
    config: deps.config,
    store: deps.store,
    hypervisor: deps.hypervisor,
    inventory,
    clock: deps.clock,
  });
  const gate = createGate({
    store: deps.store,
    hypervisor: deps.hypervisor,
    audit: deps.audit,
    clock: deps.clock,
    adapter: deps.config.hypervisor.kind,
    planTtlMinutes: deps.config.planTtlMinutes,
    ...(deps.config.backup.vmStorage !== undefined
      ? { backupDefaultStorage: deps.config.backup.vmStorage }
      : {}),
    backupStepDeadlineMs: deps.config.backup.stepDeadlineMs,
    ...(runtime ? { runtimes: runtime.runtimes() } : {}),
    onApplied: () => {
      void inventory.refreshNow().catch(() => undefined);
      void backups.refreshNow().catch(() => undefined);
      void runtime?.refreshNow().catch(() => undefined);
    },
  });
  return { inventory, gate, backups, runtime, health };
};

/**
 * The cited Q&A operation over the given ports. Start-up builds it once and keeps its `idle`
 * for shutdown, then hands it to createApp; createApp builds its own when none is given.
 */
export const buildQaService = (
  deps: Pick<AppDeps, "store" | "clock">,
  qaPorts: QaPorts,
  /**
   * The services the tool phase runs operations on (spec 038). A function because they hold this
   * Qa. Absent: no tool phase. Even when given, a model without `toolCalling` never uses it.
   */
  services?: () => OperationServices,
): Qa =>
  createQa({
    ...(services
      ? { tools: { registry: operationRegistry, services, toolSet: CHAT_BASE_TOOL_SET } }
      : {}),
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
  const domain: {
    inventory: InventoryService;
    gate: Gate;
    backups?: BackupService;
    runtime?: RuntimeInventoryService | null;
    health?: HealthService | null;
  } =
    deps.inventory && deps.gate
      ? { inventory: deps.inventory, gate: deps.gate }
      : buildDomainServices(deps);
  const runtime = deps.runtime ?? domain.runtime ?? null;
  const health =
    deps.health ??
    domain.health ??
    buildHealth(deps.config, {
      clock: deps.clock,
      vms: domain.inventory,
      ...(runtime ? { runtime } : {}),
    })?.service ??
    null;
  const backups =
    deps.backups ??
    domain.backups ??
    buildBackupService({
      config: deps.config,
      store: deps.store,
      hypervisor: deps.hypervisor,
      inventory: domain.inventory,
      clock: deps.clock,
    });
  const agentKeys = createAgentKeyService(deps.store, deps.clock);
  const agent =
    deps.agentRuntimes && deps.agentRuns
      ? {
          agentRuntimes: deps.agentRuntimes,
          agentRuns: deps.agentRuns,
          ...(deps.operations ? { operations: deps.operations } : {}),
        }
      : buildAgentServices({
          config: deps.config,
          store: deps.store,
          clock: deps.clock,
          gate: deps.gate ?? domain.gate,
          agentKeys,
        });
  // Host hygiene (spec 048): the configured service, and the job kind the scheduler offers with it.
  const builtHygiene = deps.hygiene
    ? null
    : buildHygiene(deps.config, {
        clock: deps.clock,
        store: deps.store,
        inventory: domain.inventory,
      });
  const hygiene: HygieneService | undefined = deps.hygiene ?? builtHygiene?.service;
  const inbox =
    deps.inbox ??
    createInboxService({
      store: deps.store,
      clock: deps.clock,
      backups,
      inventory: domain.inventory,
      runs: agent.agentRuns,
      ...(health ? { health } : {}),
      ...(hygiene ? { hygiene } : {}),
    });
  // Service catalog (spec 046): the configured one, and the coverage matrix over it. Both read the
  // services above; a catalog handed in without coverage gets the default coverage service.
  const builtCatalog = deps.catalog
    ? null
    : buildCatalog(deps.config, {
        clock: deps.clock,
        backups,
        inbox,
        ...(runtime ? { runtime } : {}),
        ...(health ? { health } : {}),
      });
  const catalog: CatalogService | undefined = deps.catalog ?? builtCatalog?.catalog;
  const coverage: CoverageService | undefined =
    deps.coverage ??
    builtCatalog?.coverage ??
    (catalog
      ? buildCoverage(catalog, {
          clock: deps.clock,
          backups,
          inbox,
          ...(runtime ? { runtime } : {}),
          ...(health ? { health } : {}),
        })
      : undefined);
  const qaBase =
    deps.qa ??
    buildQaPorts(
      deps.config,
      deps.hypervisor,
      undefined,
      backups,
      runtime ?? undefined,
      health ?? undefined,
    );
  // The central log store (spec 061): the configured service, and its live Q&A source when this
  // function built the Q&A ports. Start-up that hands in its own ports adds the source itself.
  const builtLogs = deps.logs
    ? null
    : buildLogs(deps.config, {
        clock: deps.clock,
        inventory: domain.inventory,
        llm: qaBase.llm,
        ...(runtime ? { runtime } : {}),
        ...(catalog ? { catalog } : {}),
        ...(deps.logsFakeStore ? { fakeStore: deps.logsFakeStore } : {}),
      });
  const logs: LogService | undefined = deps.logs ?? builtLogs?.service;
  const qaPorts = deps.qa
    ? qaBase
    : withLogsSource(qaBase, builtLogs, {
        clock: deps.clock,
        uiBaseUrl: deps.config.publicUrl,
      });
  const services: AppServices = {
    ...deps,
    sessions: createSessionManager({
      store: deps.store,
      clock: deps.clock,
      publicUrl: deps.config.publicUrl,
    }),
    agentKeys,
    ...agent,
    inventory: domain.inventory,
    gate: deps.gate ?? domain.gate,
    backups,
    ...(runtime ? { runtime } : {}),
    ...(health ? { health } : {}),
    ...(hygiene ? { hygiene } : {}),
    ...(logs ? { logs } : {}),
    ...(catalog ? { catalog } : {}),
    ...(coverage ? { coverage } : {}),
    qa: qaPorts,
    qaReview: createQaReview(deps.store),
    inbox,
    qaConfirmations:
      deps.qaConfirmations ??
      createQaConfirmations({
        store: deps.store,
        registry: operationRegistry,
        services: () => services,
        clock: deps.clock,
      }),
    documents: createDocumentService({
      sources: qaPorts.sources,
      deadlineMs: qaPorts.sourceDeadlineMs,
      clock: deps.clock,
      runbookMatch: deps.config.runbookMatch,
    }),
    scheduler:
      deps.scheduler ??
      buildScheduler({
        store: deps.store,
        hypervisor: deps.hypervisor,
        backups,
        probes: qaPorts.probes,
        clock: deps.clock,
        timeZone: deps.config.timeZone,
        ...(builtHygiene ? { hygieneJob: builtHygiene.job } : {}),
      }),
    timeline: createTimelineService({
      sources: [
        createAuditEventSource(deps.store),
        createBackupEventSource(backups),
        createScheduleEventSource(deps.store),
      ],
    }),
    qaService: deps.qaService ?? buildQaService(deps, qaPorts, () => services),
  };
  // The scripted agent's tool calls run on these services (spec 053).
  agent.operations?.bind(() => services);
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

  app.route("/api", createApiApp(services));
  app.route("/auth", createAuthApp(services));

  app.all("/mcp", createMcpHandler(services, { sessionCookieName: SESSION_COOKIE }));

  // Everything else is the UI (assets, then React Router pages). Mounted last.
  if (deps.web !== false) mountWeb(app, deps.web ?? {});

  return app;
};
