// Composition root (T032): load config, open and migrate the built-in record store, check record
// ownership, connect identity and the hypervisor, then listen.
import { readFileSync } from "node:fs";
import { serve } from "@hono/node-server";
import { createConsoleUpgrade } from "@infra-plane/api";
import {
  type CatalogService,
  type ContextEngineService,
  checkRecordOwnership,
  createAgentKeyService,
  createAuditService,
  createConsoleSessions,
  createInboxService,
  createKnowledgeService,
  createQaReview,
  type HypervisorPort,
  parseTokenKey,
  type Qa,
  type RecordRouting,
  recoverQa,
  type SandboxReaper,
  seedCredentialsRetrySchedule,
  seedExpirySchedule,
  startTicker,
} from "@infra-plane/core";
import { type ExpiryControl, startExpiryControl } from "@infra-plane/expiry-fake";
import {
  createFakeHypervisor,
  type FakeControl,
  type FakeHypervisor,
  startFakeControl,
} from "@infra-plane/hypervisor-fake";
import { createProxmoxHypervisor } from "@infra-plane/hypervisor-proxmox";
import { createOidcIdentity } from "@infra-plane/identity-oidc";
import { createDemoLogs, type LogsControl, startLogsControl } from "@infra-plane/logs-fake";
import {
  createFakeMcpUpstream,
  type McpUpstreamControl,
  startMcpUpstreamControl,
} from "@infra-plane/mcp-upstream-fake";
import { type MountControl, startMountControl } from "@infra-plane/mount-fake";
import { type RunningPlugin, startExamplePlugin } from "@infra-plane/plugin-example";
import {
  type FakeControl as RuntimeFakeControl,
  startRuntimeControl,
} from "@infra-plane/runtime-fake";
import { type FakeSourceControl, startFakeSourceControl } from "@infra-plane/source-fake";
import { type StorageControl, startStorageControl } from "@infra-plane/storage-fake";
import { createPostgresStore, migrate } from "@infra-plane/store-postgres";
import {
  buildAgentServices,
  buildRunFollower,
  ensureConfiguredAgentRuntime,
  startPaperclipFixture,
} from "./agent-runtime-wiring.js";
import { startAlertsControl } from "./alerts-control.js";
import { buildDomainServices, buildQaService, createApp } from "./app.js";
import { buildAuditExport } from "./audit-export-wiring.js";
import { buildAuthorization } from "./authz-wiring.js";
import { buildCaptureServices } from "./capture-wiring.js";
import { buildCatalog } from "./catalog-wiring.js";
import { type Config, loadConfig } from "./config.js";
import { seedDemoDeploys } from "./deploy-wiring.js";
import { startConfiguredDiscoveryControl } from "./discovery-wiring.js";
import { drain } from "./drain.js";
import { buildDesiredPorts, buildDrift } from "./drift-wiring.js";
import { assertArchiveHost, assertNoPoolConflicts } from "./drill-wiring.js";
import { withEngines } from "./engines-wiring.js";
import { buildEntityNames } from "./entity-names.js";
import type { GatewayHolder } from "./env.js";
import { createGatewayApp } from "./gateway-app.js";
import { buildGateway } from "./gateway-wiring.js";
import { buildGuardChain } from "./guard-wiring.js";
import { startHistoryControl } from "./history-control.js";
import { seedDemoStatusNote } from "./household-wiring.js";
import { buildHygiene } from "./hygiene-wiring.js";
import { hypervisorLabel } from "./hypervisor-label.js";
import { buildDriftChecks } from "./iac-wiring.js";
import { buildImageUpdatesWiring } from "./image-updates-wiring.js";
import { buildIncidents } from "./incidents-wiring.js";
import { buildLogs, withLogsSource } from "./logs-wiring.js";
import { buildMemoryPort } from "./memory-wiring.js";
import { startConfiguredProvisioningControl } from "./provisioning-control.js";
import { buildQaPorts } from "./qa-wiring.js";
import { RECORD_TYPES } from "./record-types.js";
import { buildTimeline, createReportBinding } from "./reports-wiring.js";
import { buildRuntime } from "./runtime-wiring.js";
import { assertSandboxHost } from "./sandbox-wiring.js";
import { buildScheduler } from "./scheduler-wiring.js";
import { buildSecrets } from "./secrets-wiring.js";
import { seedDemoCapacityHistory } from "./storage-wiring.js";
import { createSessionSubjectTokens } from "./subject-tokens.js";
import { withWikis } from "./wikis-wiring.js";

const createHypervisor = (config: Config): HypervisorPort => {
  if (config.hypervisor.kind === "fake") return createFakeHypervisor() as FakeHypervisor;
  const pve = config.hypervisor;
  return createProxmoxHypervisor({
    baseUrl: pve.url,
    tokenId: pve.tokenId,
    tokenSecret: pve.tokenSecret,
    insecureTls: pve.insecureTls,
    ...(pve.caFile !== undefined ? { ca: readFileSync(pve.caFile, "utf8") } : {}),
    // The console-only user (spec 062); read once from the environment by the configuration.
    ...(pve.console !== undefined ? { console: pve.console } : {}),
    // Fleecing (spec 081 D12): sent with a backup only when a storage is named.
    ...(config.backup.fleecingStorage !== undefined
      ? { fleecingStorage: config.backup.fleecingStorage }
      : {}),
  });
};

/**
 * Role `gateway` (spec 171 D6): the MCP gateway alone. It needs the database (upstream records,
 * agent keys, audit) and the MCP upstream settings; it builds no UI, sign-in, hypervisor or
 * scheduler, and serves only the gateway route, the internal routes, `/healthz` and `/readyz`.
 */
const mainGateway = async (config: Config): Promise<void> => {
  const clock = () => new Date();
  await migrate(config.databaseUrl);
  const store = createPostgresStore({ connectionString: config.databaseUrl });
  const audit = createAuditService(store, clock, { readWindowSec: config.auditReadWindowSec });
  const mcpUpstreamFake =
    config.mcpUpstreams?.source === "fake" ? createFakeMcpUpstream() : undefined;
  // The gateway role has no model service, so the llm-judge adapter is left out (spec 173 D6).
  const guardChain = buildGuardChain(config.guard, { llm: () => null, withoutLlmJudge: true });
  // The Keycloak delegation adapter reads the operator's token from the sessions the app role
  // sealed (spec 180 D7): this role asks the provider to refresh it, so it needs the sign-in
  // adapter (discovery only) and the sealing key. Without the adapter nothing of this is built.
  const tokenKey = config.oidc.tokenKeyEnv
    ? parseTokenKey(process.env[config.oidc.tokenKeyEnv] ?? "")
    : null;
  const subjectTokens =
    config.delegation.adapters.includes("keycloak") && tokenKey
      ? createSessionSubjectTokens({
          store,
          identity: await createOidcIdentity({
            issuerUrl: config.oidc.issuer,
            clientId: config.oidc.clientId,
            clientSecret: config.oidc.clientSecret,
            redirectUri: `${config.publicUrl}/auth/callback`,
            groupsClaim: config.oidc.groupsClaim,
            operatorSubjects: config.oidc.operatorSubjects,
            allowInsecureHttp: config.oidc.allowInsecureHttp,
            keepRefreshToken: true,
            ...(config.oidc.operatorGroup !== undefined
              ? { operatorGroup: config.oidc.operatorGroup }
              : {}),
          }),
          key: tokenKey,
          clock,
        })
      : undefined;
  const gateway = buildGateway(config, {
    ...(subjectTokens ? { subjectTokens } : {}),
    clock,
    store,
    audit,
    agentKeys: createAgentKeyService(store, clock),
    ...(guardChain.enabled ? { guard: guardChain } : {}),
    ...(mcpUpstreamFake ? { fake: mcpUpstreamFake } : {}),
  });
  const app = createGatewayApp({ store, gateway, clock, token: config.gateway.token, config });
  const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
    console.log(`infra-plane gateway listening on :${info.port}`);
  });
  const shutdown = () => {
    server.close(() => {
      void store.close().finally(() => process.exit(0));
    });
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
};

const main = async (): Promise<void> => {
  const config = loadConfig();
  // One line naming the non-secret variables the realm manifest replaces (spec 125 D1, D7).
  for (const warning of config.realm.warnings) console.warn(warning);
  if (config.role === "gateway") return mainGateway(config);
  // The catalog is built after the gate; the network service resolves targets through this.
  const catalogHolder: { current: CatalogService | undefined } = { current: undefined };
  const gatewayHolder: GatewayHolder = { current: undefined };
  const clock = () => new Date();

  // Fail on the hypervisor setting before touching the database.
  const hypervisor = createHypervisor(config);

  // Demo only: an HTTP port that stops and starts fake VMs "out of band" (quickstart step 3).
  // It exists only with IP_HYPERVISOR=fake; with a real hypervisor the variable is refused.
  const controlPort = process.env.IP_FAKE_CONTROL_PORT;
  let fakeControl: FakeControl | null = null;
  if (controlPort) {
    if (config.hypervisor.kind !== "fake") {
      throw new Error("IP_FAKE_CONTROL_PORT is only allowed with IP_HYPERVISOR=fake");
    }
    const port = Number(controlPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("IP_FAKE_CONTROL_PORT must be a port number");
    }
    fakeControl = await startFakeControl(hypervisor as FakeHypervisor, port);
    console.log(`fake hypervisor control listening on :${fakeControl.port}`);
  }

  await migrate(config.databaseUrl);
  const store = createPostgresStore({ connectionString: config.databaseUrl });
  // Slice 1 routes every record type to the built-in store (ADR-0011, ADR-0013).
  const routing = Object.fromEntries(
    RECORD_TYPES.map((t) => [t, { ownerId: "builtin-postgres", store }]),
  ) as RecordRouting;
  checkRecordOwnership(routing);

  const identity = await createOidcIdentity({
    issuerUrl: config.oidc.issuer,
    clientId: config.oidc.clientId,
    clientSecret: config.oidc.clientSecret,
    redirectUri: `${config.publicUrl}/auth/callback`,
    groupsClaim: config.oidc.groupsClaim,
    operatorSubjects: config.oidc.operatorSubjects,
    allowInsecureHttp: config.oidc.allowInsecureHttp,
    keepRefreshToken: config.oidc.keepRefreshToken,
    ...(config.oidc.operatorGroup !== undefined
      ? { operatorGroup: config.oidc.operatorGroup }
      : {}),
  });
  const audit = createAuditService(store, clock, {
    readWindowSec: config.auditReadWindowSec,
  });
  // Authorization (spec 113): built before the gate, which asks it; the tree it reads is bound
  // below once the inventory, runtime and catalog exist. start() refuses an invalid policy set and
  // seeds owner bindings, so a switch to `cedar` cannot lock the operator out.
  const authzBuilt = buildAuthorization(config, { store, audit, clock });
  const authzSeeded = await authzBuilt.start();
  if (authzSeeded.seededOwners + authzSeeded.seededBindings > 0) {
    console.log(
      `authorization: seeded ${authzSeeded.seededOwners} owner binding(s) and ${authzSeeded.seededBindings} from the bindings file`,
    );
  }

  // Workload-runtime hosts (spec 044): built from the configuration, absent when none is set.
  // A host's token is read from the environment variable its entry names; nothing here logs it.
  const builtRuntime = buildRuntime(config, { clock });
  const runtime = builtRuntime?.inventory;
  // Demo only: an HTTP port that stops, starts and changes fake workloads "out of band".
  const runtimeControlPort = process.env.IP_RUNTIME_CONTROL_PORT;
  let runtimeControl: RuntimeFakeControl | null = null;
  if (runtimeControlPort) {
    if (!builtRuntime || builtRuntime.fakes.length === 0) {
      throw new Error("IP_RUNTIME_CONTROL_PORT is only allowed with fake runtime hosts");
    }
    const port = Number(runtimeControlPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("IP_RUNTIME_CONTROL_PORT must be a port number");
    }
    runtimeControl = await startRuntimeControl(builtRuntime.fakes, port);
    console.log(`fake runtime control listening on :${runtimeControl.port}`);
  }

  // Plans left applying by a previous process are closed as unknown, never retried (FR-014).
  const {
    inventory,
    gate,
    backups,
    dependencyWiring,
    drills,
    drillJob,
    deploys,
    network: networkWiring,
    provisioning: provisioningWiring,
    deployRunners,
    monitoring,
    storage,
    builtStorage,
    housekeeping,
    expiry,
    builtExpiry,
    hostPorts,
    hostCommand,
    certRenewal,
    discovery: discoveryWiring,
    credentials,
  } = buildDomainServices({
    catalogHolder,
    gatewayHolder,
    config,
    store,
    hypervisor,
    audit,
    authz: authzBuilt.service,
    clock,
    ...(runtime ? { runtime } : {}),
  });

  const discovery = discoveryWiring?.service;

  // Demo only: the fake storage instances and the fake mount probe have control ports, and the
  // demo history is seeded as capacity samples (quickstart step 1).
  let storageControl: StorageControl | null = null;
  let mountControl: MountControl | null = null;
  if (builtStorage && config.storage?.source === "fake") {
    const seeded = await seedDemoCapacityHistory(store, clock());
    console.log(`seeded ${seeded} demo capacity sample(s)`);
    const portOf = (name: string): number | null => {
      const v = process.env[name];
      if (!v) return null;
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > 65535)
        throw new Error(`${name} must be a port number`);
      return n;
    };
    const sp = portOf("IP_STORAGE_CONTROL_PORT");
    if (sp !== null) {
      storageControl = await startStorageControl(builtStorage.fakes.storage, sp);
      console.log(`fake storage control listening on :${storageControl.port}`);
    }
    const mp = portOf("IP_MOUNT_CONTROL_PORT");
    if (mp !== null) {
      mountControl = await startMountControl(builtStorage.fakes.probes, mp);
      console.log(`fake mount control listening on :${mountControl.port}`);
    }
  } else if (process.env.IP_STORAGE_CONTROL_PORT || process.env.IP_MOUNT_CONTROL_PORT) {
    throw new Error(
      "IP_STORAGE_CONTROL_PORT and IP_MOUNT_CONTROL_PORT are only allowed with IP_STORAGE=fake",
    );
  }
  // Demo only: the fake expiry source has a control port that moves its dates and tunnels, so a
  // demo or an e2e run can make time pass (spec 065 quickstart).
  let expiryControl: ExpiryControl | null = null;
  const expiryControlPort = process.env.IP_EXPIRY_CONTROL_PORT;
  if (expiryControlPort) {
    if (!builtExpiry || builtExpiry.fakes.length === 0) {
      throw new Error("IP_EXPIRY_CONTROL_PORT is only allowed with IP_EXPIRY=fake");
    }
    const port = Number(expiryControlPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("IP_EXPIRY_CONTROL_PORT must be a port number");
    }
    expiryControl = await startExpiryControl(builtExpiry.fakes, port, clock);
    console.log(`fake expiry control listening on :${expiryControl.port}`);
  }
  // Health (spec 045) is built with the domain services (buildMonitoring): sources joined with the
  // runtime inventory, the hypervisor's VMs, the detectors and the storage check source (spec 060).
  // The service exists when a health source, a runtime host or storage is configured (D16).
  // Credentials are read from the variables each source names; nothing here logs them.
  const health = monitoring?.health?.service;
  const alerts = monitoring?.alerts ?? undefined;
  const detectors = monitoring?.detectors ?? undefined;
  // Demo only: an HTTP port that lapses the demo heartbeat "out of band" (quickstart step 5).
  const alertsControlPort = process.env.IP_ALERTS_CONTROL_PORT;
  let alertsControl: Awaited<ReturnType<typeof startAlertsControl>> | null = null;
  if (alertsControlPort) {
    if (!monitoring?.lapseHeartbeat) {
      throw new Error("IP_ALERTS_CONTROL_PORT is only allowed with IP_ALERTS=fake");
    }
    const port = Number(alertsControlPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("IP_ALERTS_CONTROL_PORT must be a port number");
    }
    alertsControl = await startAlertsControl(
      {
        lapse: monitoring.lapseHeartbeat,
        ping: async (name) => {
          await detectors?.ping(name);
          await health?.refreshNow();
          await alerts?.evaluateNow();
        },
        notifiers: monitoring.fakeNotifiers,
      },
      port,
    );
    console.log(`fake alerts control listening on :${alertsControl.port}`);
  }
  // Demo only (spec 130): an HTTP port that makes the fake metrics history drop one subject, so
  // the demo's learned detector goes down "out of band". Needs IP_ALERTS=fake.
  let historyControl: Awaited<ReturnType<typeof startHistoryControl>> | null = null;
  const historyControlPort = process.env.IP_HISTORY_CONTROL_PORT;
  if (historyControlPort) {
    const drop = monitoring?.dropHistory;
    const fake = monitoring?.history?.fakes[0];
    if (!drop || !fake) {
      throw new Error(
        "IP_HISTORY_CONTROL_PORT is only allowed with IP_ALERTS=fake and a fake metrics history",
      );
    }
    const port = Number(historyControlPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("IP_HISTORY_CONTROL_PORT must be a port number");
    }
    historyControl = await startHistoryControl(
      { setDropped: drop, dropped: () => fake.dropped() },
      port,
    );
    console.log(`fake history control listening on :${historyControl.port}`);
  }
  // Restore drills (spec 049): the pool must hold no VM that is not a drill target.
  await assertNoPoolConflicts(drills);
  await assertArchiveHost(config, hostPorts?.hostAccess ?? null);
  await assertSandboxHost(config, hostPorts?.hostAccess ?? null);
  const recovered = await gate.recover();
  if (recovered > 0) console.log(`recovered ${recovered} plan(s) left applying: outcome unknown`);

  // Turns left streaming by a previous process fail; stale level-3 runs close as deadline.
  const qa = await recoverQa({ store, clock, audit });
  if (qa.failed + qa.deadline + qa.invalid > 0) {
    console.log(
      `recovered Q&A: ${qa.failed} streaming answer(s) failed, ${qa.deadline} judge run(s) closed, ${qa.invalid} invalid record(s) skipped`,
    );
  }

  // The memory wiki (spec 179): the adapter IP_MEMORY names, started here so a git directory or a
  // missing git binary stops the start-up with the doc page, not the first proposal.
  const memoryPort = buildMemoryPort(config.memory);
  if (memoryPort && "init" in memoryPort && typeof memoryPort.init === "function") {
    await memoryPort.init();
  }
  // Demo only: the scripted document source has its own control port (pnpm demo:qa).
  const qaPortsBase = buildQaPorts(
    config,
    hypervisor,
    undefined,
    backups,
    runtime,
    health,
    storage ?? undefined,
    alerts ? { service: alerts, ...(detectors ? { detectors } : {}) } : undefined,
    { store, clock },
    memoryPort ?? undefined,
  );
  // Model providers and roles (spec 122): read the app's records, refuse local-only with a
  // provider that is not on a private address, then probe tool calling without holding start-up.
  for (const note of config.models.notes) console.warn(`models: ${note}`);
  if (qaPortsBase.models) {
    await qaPortsBase.models.load();
    const modelProblems = await qaPortsBase.models.startupProblems();
    if (modelProblems.length > 0) {
      throw new Error(
        `local-only mode is on, but ${modelProblems.join("; ")} (see docs/models.md)`,
      );
    }
    void qaPortsBase.models.refreshProbes().catch(() => undefined);
  }
  // A malformed docs wiki still serves its valid notes; the problems are logged once (spec 096 D3).
  for (const problem of qaPortsBase.wikiProblems ?? []) console.warn(`app docs wiki: ${problem}`);
  let sourceControl: FakeSourceControl | null = null;
  if (config.fakeSource?.controlPort && qaPortsBase.fakeSource) {
    sourceControl = await startFakeSourceControl(
      qaPortsBase.fakeSource,
      config.fakeSource.controlPort,
    );
    console.log(`fake document source control listening on :${sourceControl.port}`);
  }

  // One Q&A service: the app serves turns with it and shutdown waits on its background judges.
  // One Inbox service: the API routes and the inbox operations read and write through it.
  // Desired vs actual (spec 056): the catalog source reaches the catalog service through a
  // reference, because the catalog is built after the Inbox, which reads drift.
  let catalogRef: CatalogService | undefined;
  const drift =
    buildDrift(config, {
      clock,
      ...(runtime ? { runtime } : {}),
      catalog: () => catalogRef,
    }) ?? undefined;
  // The demo's earlier deploys, so a first deploy has a revision pair (IP_DEPLOY=fake only).
  if (deploys) await seedDemoDeploys(config, deploys, clock);
  // The demo's one household status note (spec 133), so the status page shows a reason.
  if (await seedDemoStatusNote(config, store, clock)) console.log("seeded the demo status note");
  // Scheduled drift checks (spec 073): stack, config and IaC evidence, and the opt-in reconcile.
  const driftChecksBuilt =
    buildDriftChecks(config, {
      store,
      clock,
      gate,
      ...(drift ? { drift } : {}),
      ...(deploys ? { deploys } : {}),
      ...(deployRunners ? { deployRunners } : {}),
      ...(provisioningWiring ? { runners: provisioningWiring.runners } : {}),
    }) ?? undefined;
  const driftChecks = driftChecksBuilt?.service;
  // Secret inventory (spec 057): names, folders and ages; no value is ever read.
  const secrets =
    buildSecrets(config, {
      clock,
      desired: () => buildDesiredPorts(config, { catalog: () => catalogRef }),
      catalog: () => catalogRef,
    }) ?? undefined;
  const network = networkWiring?.service;
  // Available image updates (spec 075): sources from the file, summaries by the configured model.
  const imageUpdatesWiring = buildImageUpdatesWiring(config, {
    store,
    clock,
    llm: qaPortsBase.llm,
    desired: buildDesiredPorts(config, { catalog: () => catalogRef }),
    gate,
  });
  const imageUpdates = imageUpdatesWiring?.service;
  const agent = buildAgentServices({
    config,
    store,
    clock,
    gate,
    agentKeys: createAgentKeyService(store, clock),
  });
  const paperclipFixture = await startPaperclipFixture(config);
  if (paperclipFixture) {
    console.log(`demo paperclip fixture listening on 127.0.0.1:${paperclipFixture.port}`);
  }
  await ensureConfiguredAgentRuntime(config, agent);
  const follower = buildRunFollower(config, agent);
  // Host hygiene (spec 048): the facts port named by the configuration, its service and job kind.
  const hygieneBuilt = buildHygiene(config, {
    clock,
    store,
    inventory,
    ...(hostPorts ? { port: hostPorts.facts, actions: hostPorts.actions } : {}),
  });
  // Host access (spec 064): prime the effective targets so the first plan sees the app's hosts.
  await hostPorts?.hostAccess.targets();
  const hygiene = hygieneBuilt?.service;
  // The engines are built after the Inbox; the Inbox reads them through this holder (spec 085).
  const enginesHolder: { current: ContextEngineService | undefined } = { current: undefined };
  const inbox = createInboxService({
    engines: { unreachable: async () => (await enginesHolder.current?.unreachable()) ?? [] },
    store,
    clock,
    hypervisorLabel: hypervisorLabel(config),
    backups,
    inventory,
    runs: agent.agentRuns,
    ...(health ? { health } : {}),
    ...(storage ? { storage } : {}),
    ...(hygiene ? { hygiene } : {}),
    ...(expiry ? { expiry } : {}),
    ...(drills ? { drills: drills.service } : {}),
    ...(discovery ? { discovery } : {}),
    ...(drift ? { drift } : {}),
    ...(driftChecks ? { driftChecks } : {}),
    ...(secrets ? { secrets } : {}),
    ...(deploys ? { deploys } : {}),
    ...(network ? { network } : {}),
    ...(provisioningWiring ? { provisioning: provisioningWiring.service } : {}),
    ...(imageUpdates ? { imageUpdates } : {}),
    incidentSuggestAfterMs: config.incident.suggestAfterMinutes * 60_000,
  });
  // Pull requests open with a short-lived credential when a broker mints one (spec 115).
  const capture = buildCaptureServices(config, {
    ...(credentials ? { credentials: credentials.service } : {}),
  });
  // Incidents (spec 066): built here so the scheduler can offer the `incident.draft` job.
  const incidentsBuilt = buildIncidents(config, {
    store,
    clock,
    audit,
    inbox,
    llm: qaPortsBase.llm,
    knowledgeStore: capture.knowledgeStore,
  });
  // The service catalog (spec 046) and the central log store (spec 061), which places lines on
  // the catalog's services. The demo store is built here so its control port and the app share it.
  const builtCatalog = buildCatalog(config, {
    clock,
    backups,
    inbox,
    ...(runtime ? { runtime } : {}),
    ...(health ? { health } : {}),
    ...(expiry ? { expiry } : {}),
  });
  const logsFakeStore = config.logs?.source === "fake" ? createDemoLogs({ clock }) : undefined;
  let logsControl: LogsControl | null = null;
  const logsControlPort = process.env.IP_LOGS_CONTROL_PORT;
  if (logsControlPort) {
    if (!logsFakeStore) throw new Error("IP_LOGS_CONTROL_PORT is only allowed with IP_LOGS=fake");
    const port = Number(logsControlPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("IP_LOGS_CONTROL_PORT must be a port number");
    }
    logsControl = await startLogsControl([logsFakeStore], port);
    console.log(`fake log store control listening on :${logsControl.port}`);
  }
  // The demo MCP upstream (spec 077) and its control port, so e2e can make it slow or down.
  const mcpUpstreamFake =
    config.mcpUpstreams?.source === "fake" ? createFakeMcpUpstream() : undefined;
  let mcpUpstreamControl: McpUpstreamControl | null = null;
  const mcpUpstreamControlPort = process.env.IP_MCP_UPSTREAMS_CONTROL_PORT;
  if (mcpUpstreamControlPort) {
    if (!mcpUpstreamFake) {
      throw new Error("IP_MCP_UPSTREAMS_CONTROL_PORT is only allowed with IP_MCP_UPSTREAMS=fake");
    }
    const port = Number(mcpUpstreamControlPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("IP_MCP_UPSTREAMS_CONTROL_PORT must be a port number");
    }
    mcpUpstreamControl = await startMcpUpstreamControl(mcpUpstreamFake, port);
    console.log(`fake MCP upstream control listening on :${mcpUpstreamControl.port}`);
  }
  // Demo only (spec 126 D8): the example plugin runs in this process on a loopback port, the way
  // the fake control ports do, so the demo has an out-of-process adapter to show.
  let examplePlugin: RunningPlugin | null = null;
  if (config.pluginExample) {
    examplePlugin = await startExamplePlugin(config.pluginExample.port, { now: clock });
    console.log(`example plugin listening on ${examplePlugin.url}`);
  }
  const builtLogs = buildLogs(config, {
    clock,
    inventory,
    llm: qaPortsBase.llm,
    ...(runtime ? { runtime } : {}),
    ...(builtCatalog ? { catalog: builtCatalog.catalog } : {}),
    ...(logsFakeStore ? { fakeStore: logsFakeStore } : {}),
  });
  const logs = builtLogs?.service;
  const qaPorts = withWikis(
    withEngines(withLogsSource(qaPortsBase, builtLogs, { clock, uiBaseUrl: config.publicUrl }), {
      store,
      clock,
      timeZone: config.timeZone,
      limits: config.engineLimits,
    }),
    { store, clock, config },
  );
  // The records are layered over the file's wikis before the first turn; a wiki that cannot be
  // read is logged once and listed in Settings, and never stops the others (spec 121 D1).
  await qaPorts.wikiConfig?.refresh();
  for (const problem of qaPorts.wikiConfig?.problemLines() ?? []) {
    if (!problem.startsWith("app-docs:")) console.warn(`wiki ${problem}`);
  }
  // The audit span export (spec 123): one service shared by the app, the operations and the push
  // ticker below. Off until IP_AUDIT_EXPORT_FILE or a record in the app configures it.
  const auditExport = buildAuditExport({ store, clock, config }).service;
  await auditExport.refresh();
  enginesHolder.current = qaPorts.engineService;
  catalogRef = builtCatalog?.catalog;
  catalogHolder.current = catalogRef;
  // One scheduler service: the API routes and the schedule operations read and write through it,
  // and the ticker runs what is due. Runs left running by a stopped process close as interrupted.
  const reportBinding = createReportBinding();
  const scheduler = buildScheduler({
    store,
    hypervisor,
    gate,
    safetyRule: config.safetySnapshots,
    backups,
    probes: qaPorts.probes,
    clock,
    timeZone: config.timeZone,
    jobServices: reportBinding.services,
    ...(hygieneBuilt ? { hygieneJob: hygieneBuilt.job } : {}),
    ...(builtExpiry ? { expiryJob: builtExpiry.job } : {}),
    ...(credentials?.job ? { credentialsJob: credentials.job } : {}),
    ...(drillJob ? { drillJob } : {}),
    ...(networkWiring ? { networkJob: networkWiring.job } : {}),
    ...(driftChecksBuilt ? { driftCheckJob: driftChecksBuilt.job } : {}),
    incidentJob: incidentsBuilt.job,
    ...(provisioningWiring ? { provisioningJob: provisioningWiring.job } : {}),
    ...(imageUpdatesWiring ? { imageUpdatesJob: imageUpdatesWiring.job } : {}),
  });
  // Expiry watch (spec 065): the collect schedule exists from the first start (never re-created).
  if (builtExpiry && (await seedExpirySchedule(scheduler, store, builtExpiry.collectEvery))) {
    console.log("seeded the expiry.collect schedule");
  }
  // Credential broker (spec 115): the revoke-retry schedule exists while a broker mints.
  if (credentials?.job && (await seedCredentialsRetrySchedule(scheduler, store))) {
    console.log("seeded the credentials.revoke-retry schedule");
  }
  const interrupted = await scheduler.recover();
  if (interrupted > 0)
    console.log(`recovered ${interrupted} schedule run(s) interrupted by a restart`);
  authzBuilt.bind({ inventory, runtime, catalog: () => catalogRef });
  const entityNamesOf = buildEntityNames({
    inventory,
    ...(builtCatalog ? { catalog: builtCatalog.catalog } : {}),
  });
  // The guard (spec 173): one chain for the chat turn and the gateway; off unless IP_GUARD names one.
  const guard = buildGuardChain(config.guard, { llm: () => qaPorts.llm });
  const qaService: Qa = buildQaService(
    { store, clock },
    qaPorts,
    () => ({
      store,
      hypervisor,
      audit,
      authz: authzBuilt.service,
      clock,
      agentKeys: createAgentKeyService(store, clock),
      inventory,
      gate,
      backups,
      timeline: buildTimeline(
        store,
        backups,
        alerts !== undefined,
        deploys ?? undefined,
        network,
        provisioningWiring?.service,
        imageUpdates,
        qaPorts.engineService,
        discovery !== undefined,
      ),
      ...(alerts ? { alerts } : {}),
      ...(detectors ? { detectors } : {}),
      // The gateway is built inside createApp; the holder is read when a turn starts (spec 078).
      ...(gatewayHolder.current ? { gateway: gatewayHolder.current } : {}),
      ...(gatewayHolder.admin ? { gatewayAdmin: gatewayHolder.admin } : {}),
      qaService,
      ...(qaPorts.engineService ? { engines: qaPorts.engineService } : {}),
      ...(qaPorts.wikis ? { wikis: qaPorts.wikis } : {}),
      ...(qaPorts.wikiConfig ? { wikiConfig: qaPorts.wikiConfig } : {}),
      auditExport,
      // The knowledge tools search the same sources the answer path does (spec 120).
      knowledge: createKnowledgeService({
        sources: qaPorts.sources,
        deadlineMs: qaPorts.sourceDeadlineMs,
        clock,
        entityNames: entityNamesOf,
      }),
      qaReview: createQaReview(store),
      inbox,
      incidents: incidentsBuilt.service,
      ...(drift ? { drift } : {}),
      ...(driftChecks ? { driftChecks } : {}),
      ...(secrets ? { secrets } : {}),
      ...(deploys ? { deploys } : {}),
      ...(network ? { network } : {}),
      ...(provisioningWiring ? { provisioning: provisioningWiring.service } : {}),
      ...(imageUpdates ? { imageUpdates } : {}),
      scheduler,
      ...(logs ? { logs } : {}),
      ...(runtime ? { runtime } : {}),
      ...(health ? { health } : {}),
      ...(storage ? { storage } : {}),
    }),
    entityNamesOf,
    guard,
  );
  // Operator console sessions (spec 062): the app and the websocket upgrade share one service, so
  // the one-per-VM-per-operator rule holds across both.
  const consoleSessions = createConsoleSessions({ hypervisor, audit, clock });
  const retroHolder: { current: (() => Promise<void>) | undefined } = { current: undefined };
  const sandboxHolder: {
    current: SandboxReaper | undefined;
    startup?: (() => Promise<void>) | undefined;
  } = { current: undefined };
  const memoryHolder: { current: (() => Promise<void>) | undefined } = { current: undefined };
  const app = createApp({
    retroHolder,
    sandboxHolder,
    memoryHolder,
    memoryPort,
    ...(mcpUpstreamFake ? { mcpUpstreamFake } : {}),
    guard,
    config,
    store,
    identity,
    hypervisor,
    audit,
    authz: authzBuilt.service,
    clock,
    inventory,
    gate,
    backups,
    consoleSessions,
    dependencyWiring,
    ...agent,
    ...(runtime ? { runtime } : {}),
    ...(health ? { health } : {}),
    ...(storage ? { storage } : {}),
    ...(housekeeping ? { housekeeping } : {}),
    ...(builtCatalog ? { catalog: builtCatalog.catalog, coverage: builtCatalog.coverage } : {}),
    ...(drift ? { drift } : {}),
    ...(driftChecks ? { driftChecks } : {}),
    ...(driftChecksBuilt ? { reconciler: driftChecksBuilt.reconciler } : {}),
    ...(secrets ? { secrets } : {}),
    ...(deploys ? { deploys } : {}),
    ...(network ? { network } : {}),
    ...(networkWiring ? { networkJob: networkWiring.job } : {}),
    ...(provisioningWiring
      ? {
          provisioning: provisioningWiring.service,
          provisioningJob: provisioningWiring.job,
          iacRunners: provisioningWiring.runners,
        }
      : {}),
    ...(imageUpdates ? { imageUpdates } : {}),
    ...(imageUpdatesWiring ? { imageUpdatesJob: imageUpdatesWiring.job } : {}),
    catalogHolder,
    gatewayHolder,
    ...(deployRunners ? { deployRunners } : {}),
    ...(alerts ? { alerts } : {}),
    ...(detectors ? { detectors } : {}),
    ...(hygiene ? { hygiene } : {}),
    ...(expiry ? { expiry } : {}),
    ...(builtExpiry ? { expiryJob: builtExpiry.job } : {}),
    // The credential broker the gate, the forge ports and Settings share (spec 115): createApp does
    // not build it when the gate is handed in, so production must pass it here.
    ...(credentials
      ? {
          credentials: credentials.service,
          ...(credentials.job ? { credentialsJob: credentials.job } : {}),
        }
      : {}),
    ...(hostPorts ? { hostAccess: hostPorts.hostAccess } : {}),
    // The runbook run service reads the host-command port from createApp's deps (spec 119).
    ...(hostCommand ? { hostCommand } : {}),
    ...(certRenewal ? { certRenewalPort: certRenewal } : {}),
    // createApp does not build the discovery service when the gate is handed in (spec 129).
    ...(discoveryWiring ? { discoveryWiring } : {}),
    ...(logs ? { logs } : {}),
    ...(drills ? { drills: drills.service } : {}),
    ...(drillJob ? { drillJob } : {}),
    qa: qaPorts,
    qaService,
    auditExport,
    inbox,
    incidents: incidentsBuilt.service,
    incidentJob: incidentsBuilt.job,
    capture,
    scheduler,
    reportBinding,
  });
  // Demo only: a port that merges a fake pull request (IP_IAC=fake; spec 076 quickstart step 3).
  const provisioningControl = await startConfiguredProvisioningControl(provisioningWiring?.demo);
  // Demo only: a port that changes the fake devices' ports and makes sources fail (spec 129).
  const discoveryControl = await startConfiguredDiscoveryControl(discoveryWiring?.demo);
  backups.start();
  const stopTicker = startTicker({
    service: scheduler,
    onError: () => console.error("scheduler tick failed"),
  });
  // The weekly retrospective runs its own slot (IP_RETRO_SCHEDULE); nothing is built, and this
  // does nothing, until a miner is enabled (spec 177).
  // Accepted memory notes past their expiry move to expired once a day (spec 179 D6); nothing is
  // built, and this does nothing, while IP_MEMORY is unset.
  const stopMemory = startTicker({
    service: {
      tick: async () => {
        await memoryHolder.current?.();
        return [];
      },
    },
    onError: () => console.error("memory tick failed"),
  });
  const stopRetro = startTicker({
    service: {
      tick: async () => {
        await retroHolder.current?.();
        return [];
      },
    },
    onError: () => console.error("retrospective tick failed"),
  });
  // The sandbox reaper (spec 181 D6): once now, then every 5 minutes; nothing is built, and this
  // does nothing, while IP_SANDBOX is unset.
  // The adapter's start-up check (spec 186 D6): a missing runtime or a failed gVisor verify
  // refuses to start; the error names the doc page.
  await sandboxHolder.startup?.();
  await sandboxHolder.current?.runNow().catch(() => console.error("sandbox reap failed"));
  const stopSandbox = startTicker({
    service: {
      tick: async () => {
        await sandboxHolder.current?.tick();
        return [];
      },
    },
    onError: () => console.error("sandbox reaper tick failed"),
  });
  // The audit span push looks for settled rows every 30 seconds and sends them when its own
  // interval has passed (spec 123); it does nothing until an export is configured.
  const stopAuditExport = startTicker({
    service: {
      tick: async () => {
        await auditExport.tick();
        return [];
      },
    },
    onError: () => console.error("audit export tick failed"),
  });
  runtime?.start();
  follower.start();
  health?.start();
  storage?.start();
  housekeeping?.start();
  alerts?.start();
  discovery?.start();
  const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
    console.log(`infra-plane listening on :${info.port}`);
  });

  // The console websocket (GET /api/console/:vmid) is an HTTP upgrade, which Hono does not see.
  const upgradeConsole = createConsoleUpgrade({ config, store, clock, audit, consoleSessions });
  server.on("upgrade", (req, socket, head) => {
    void upgradeConsole(req, socket, head)
      .then((handled) => {
        if (!handled) socket.destroy();
      })
      .catch(() => socket.destroy());
  });

  // Give running applies and Q&A judges a short grace period; anything still applying is recovered as
  // unknown at the next start.
  const SHUTDOWN_GRACE_MS = 10_000;
  const shutdown = () => {
    // The ticker stops before the store closes; a run still going is closed at the next start.
    stopTicker();
    stopAuditExport();
    stopRetro();
    stopSandbox();
    stopMemory();
    inventory.stop();
    backups.stop();
    runtime?.stop();
    follower.stop();
    health?.stop();
    storage?.stop();
    housekeeping?.stop();
    void storageControl?.close();
    void expiryControl?.close();
    void mountControl?.close();
    alerts?.stop();
    discovery?.stop();
    void discoveryControl?.close();
    void alertsControl?.close();
    void historyControl?.close();
    void runtimeControl?.close();
    void fakeControl?.close();
    void sourceControl?.close();
    void provisioningControl?.close();
    void logsControl?.close();
    void mcpUpstreamControl?.close();
    void examplePlugin?.close();
    void paperclipFixture?.close();
    server.close(() => {
      void drain([gate.idle(), qaService.idle()], SHUTDOWN_GRACE_MS)
        .then(() => store.close())
        .finally(() => process.exit(0));
    });
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
};

main().catch((err: unknown) => {
  // Config errors name variables only; other start-up errors carry no secret values either.
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
