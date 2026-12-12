// Composition root (T032): load config, open and migrate the built-in record store, check record
// ownership, connect identity and the hypervisor, then listen.
import { readFileSync } from "node:fs";
import { serve } from "@hono/node-server";
import {
  checkRecordOwnership,
  createAgentKeyService,
  createAuditEventSource,
  createAuditService,
  createBackupEventSource,
  createInboxService,
  createQaReview,
  createScheduleEventSource,
  createTimelineService,
  type HypervisorPort,
  type Qa,
  type RecordRouting,
  recoverQa,
  startTicker,
} from "@infra-plane/core";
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
  type FakeControl as RuntimeFakeControl,
  startRuntimeControl,
} from "@infra-plane/runtime-fake";
import { type FakeSourceControl, startFakeSourceControl } from "@infra-plane/source-fake";
import { createPostgresStore, migrate } from "@infra-plane/store-postgres";
import {
  buildAgentServices,
  buildRunFollower,
  ensureConfiguredAgentRuntime,
} from "./agent-runtime-wiring.js";
import { buildDomainServices, buildQaService, createApp } from "./app.js";
import { buildCatalog } from "./catalog-wiring.js";
import { type Config, loadConfig } from "./config.js";
import { drain } from "./drain.js";
import { buildHealth } from "./health-wiring.js";
import { buildHygiene } from "./hygiene-wiring.js";
import { buildLogs, withLogsSource } from "./logs-wiring.js";
import { buildQaPorts } from "./qa-wiring.js";
import { RECORD_TYPES } from "./record-types.js";
import { buildRuntime } from "./runtime-wiring.js";
import { buildScheduler } from "./scheduler-wiring.js";

const createHypervisor = (config: Config): HypervisorPort => {
  if (config.hypervisor.kind === "fake") return createFakeHypervisor() as FakeHypervisor;
  const pve = config.hypervisor;
  return createProxmoxHypervisor({
    baseUrl: pve.url,
    tokenId: pve.tokenId,
    tokenSecret: pve.tokenSecret,
    insecureTls: pve.insecureTls,
    ...(pve.caFile !== undefined ? { ca: readFileSync(pve.caFile, "utf8") } : {}),
  });
};

const main = async (): Promise<void> => {
  const config = loadConfig();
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
    ...(config.oidc.operatorGroup !== undefined
      ? { operatorGroup: config.oidc.operatorGroup }
      : {}),
  });
  const audit = createAuditService(store, clock);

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
  const { inventory, gate, backups } = buildDomainServices({
    config,
    store,
    hypervisor,
    audit,
    clock,
    ...(runtime ? { runtime } : {}),
  });

  // Health (spec 045): sources, joined with the runtime inventory and the hypervisor's VMs. The
  // service exists when a health source or a runtime host is configured (D16). Credentials are read
  // from the variables each source names; nothing here logs them.
  const health = buildHealth(config, {
    clock,
    vms: inventory,
    ...(runtime ? { runtime } : {}),
  })?.service;
  const recovered = await gate.recover();
  if (recovered > 0) console.log(`recovered ${recovered} plan(s) left applying: outcome unknown`);

  // Turns left streaming by a previous process fail; stale level-3 runs close as deadline.
  const qa = await recoverQa({ store, clock, audit });
  if (qa.failed + qa.deadline + qa.invalid > 0) {
    console.log(
      `recovered Q&A: ${qa.failed} streaming answer(s) failed, ${qa.deadline} judge run(s) closed, ${qa.invalid} invalid record(s) skipped`,
    );
  }

  // Demo only: the scripted document source has its own control port (pnpm demo:qa).
  const qaPortsBase = buildQaPorts(config, hypervisor, undefined, backups, runtime, health);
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
  const agent = buildAgentServices({
    config,
    store,
    clock,
    gate,
    agentKeys: createAgentKeyService(store, clock),
  });
  await ensureConfiguredAgentRuntime(config, agent);
  const follower = buildRunFollower(config, agent);
  // Host hygiene (spec 048): the facts port named by the configuration, its service and job kind.
  const hygieneBuilt = buildHygiene(config, { clock, store, inventory });
  const hygiene = hygieneBuilt?.service;
  const inbox = createInboxService({
    store,
    clock,
    backups,
    inventory,
    runs: agent.agentRuns,
    ...(health ? { health } : {}),
    ...(hygiene ? { hygiene } : {}),
  });
  // The service catalog (spec 046) and the central log store (spec 061), which places lines on
  // the catalog's services. The demo store is built here so its control port and the app share it.
  const builtCatalog = buildCatalog(config, {
    clock,
    backups,
    inbox,
    ...(runtime ? { runtime } : {}),
    ...(health ? { health } : {}),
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
  const builtLogs = buildLogs(config, {
    clock,
    inventory,
    llm: qaPortsBase.llm,
    ...(runtime ? { runtime } : {}),
    ...(builtCatalog ? { catalog: builtCatalog.catalog } : {}),
    ...(logsFakeStore ? { fakeStore: logsFakeStore } : {}),
  });
  const logs = builtLogs?.service;
  const qaPorts = withLogsSource(qaPortsBase, builtLogs, { clock, uiBaseUrl: config.publicUrl });
  // One scheduler service: the API routes and the schedule operations read and write through it,
  // and the ticker runs what is due. Runs left running by a stopped process close as interrupted.
  const scheduler = buildScheduler({
    store,
    hypervisor,
    backups,
    probes: qaPorts.probes,
    clock,
    timeZone: config.timeZone,
    ...(hygieneBuilt ? { hygieneJob: hygieneBuilt.job } : {}),
  });
  const interrupted = await scheduler.recover();
  if (interrupted > 0)
    console.log(`recovered ${interrupted} schedule run(s) interrupted by a restart`);
  const qaService: Qa = buildQaService({ store, clock }, qaPorts, () => ({
    store,
    hypervisor,
    audit,
    clock,
    agentKeys: createAgentKeyService(store, clock),
    inventory,
    gate,
    backups,
    timeline: createTimelineService({
      sources: [
        createAuditEventSource(store),
        createBackupEventSource(backups),
        createScheduleEventSource(store),
      ],
    }),
    qaService,
    qaReview: createQaReview(store),
    inbox,
    scheduler,
    ...(logs ? { logs } : {}),
  }));
  const app = createApp({
    config,
    store,
    identity,
    hypervisor,
    audit,
    clock,
    inventory,
    gate,
    backups,
    ...agent,
    ...(runtime ? { runtime } : {}),
    ...(health ? { health } : {}),
    ...(hygiene ? { hygiene } : {}),
    ...(logs ? { logs } : {}),
    ...(builtCatalog ? { catalog: builtCatalog.catalog, coverage: builtCatalog.coverage } : {}),
    qa: qaPorts,
    qaService,
    inbox,
    scheduler,
  });
  backups.start();
  const stopTicker = startTicker({
    service: scheduler,
    onError: () => console.error("scheduler tick failed"),
  });
  runtime?.start();
  follower.start();
  health?.start();
  const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
    console.log(`infra-plane listening on :${info.port}`);
  });

  // Give running applies and Q&A judges a short grace period; anything still applying is recovered as
  // unknown at the next start.
  const SHUTDOWN_GRACE_MS = 10_000;
  const shutdown = () => {
    // The ticker stops before the store closes; a run still going is closed at the next start.
    stopTicker();
    inventory.stop();
    backups.stop();
    runtime?.stop();
    follower.stop();
    health?.stop();
    void runtimeControl?.close();
    void fakeControl?.close();
    void sourceControl?.close();
    void logsControl?.close();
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
