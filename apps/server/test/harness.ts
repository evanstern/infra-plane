// Test harness: createApp over the in-memory store, the fake hypervisor and the REAL OIDC adapter
// against the fake issuer. Only localhost and example.internal appear here.

import { createArchiveBackupSource } from "@infra-plane/backup-archive";
import { createHypervisorBackupSource } from "@infra-plane/backup-hypervisor";
import {
  type AgentRunService,
  type AgentRuntimeService,
  type AlertService,
  type AuditEntry,
  type BackupService,
  type BackupSourcePort,
  type CatalogService,
  type ConsoleSessions,
  type CoverageService,
  createAgentKeyService,
  createAuditService,
  createBackupService,
  createConsoleSessions,
  createDeployService,
  createExpiryCollectJob,
  createExpiryService,
  createGate,
  createHostAccessService,
  createInventoryService,
  createQaConfirmations,
  createVmTranscodes,
  type DeployRunners,
  type DesiredStatePort,
  type DetectorService,
  type DriftService,
  type ExpiryService,
  type ExpirySourcePort,
  type Gate,
  GateError,
  type HealthService,
  type HostFactsPort,
  type HousekeepingService,
  type HypervisorPort,
  type IdentityPort,
  type InventoryService,
  type LogService,
  type MediaPlacement,
  type NetworkService,
  type OperationRegistry,
  type OperationServices,
  passGuard,
  type RecordStorePort,
  type RuntimeInventoryService,
  type SchedulerService,
  type SecretsService,
  type StorageService,
  type SubjectsConfig,
  startTicker,
} from "@infra-plane/core";
import { createFakeHypervisor, type FakeHypervisor } from "@infra-plane/hypervisor-fake";
import { FAKE_OPERATOR_GROUP, type FakeIssuer, startFakeIssuer } from "@infra-plane/identity-fake";
import { createOidcIdentity } from "@infra-plane/identity-oidc";
import { createDemoLlm } from "@infra-plane/llm-fake";
import { createMemoryStore } from "@infra-plane/store-memory";
import type { Hono } from "hono";
import { buildAgentServices } from "../src/agent-runtime-wiring.js";
import { buildBackupSkip, createApp } from "../src/app.js";
import { type BuiltAuditExport, buildAuditExport } from "../src/audit-export-wiring.js";
import { buildAuthorization } from "../src/authz-wiring.js";
import { loadConfig } from "../src/config.js";
import { type BuiltCredentials, buildCredentials } from "../src/credentials-wiring.js";
import { buildDependencies } from "../src/dependencies-wiring.js";
import { buildDesiredPorts } from "../src/drift-wiring.js";
import { type BuiltDrills, buildDrills } from "../src/drill-wiring.js";
import type { AppEnv, GatewayHolder } from "../src/env.js";
import { buildHostCommand } from "../src/host-wiring.js";
import { type BuiltHygiene, buildHygiene } from "../src/hygiene-wiring.js";
import { buildDriftChecks } from "../src/iac-wiring.js";
import { buildImageUpdatesWiring } from "../src/image-updates-wiring.js";
import { buildProvisioningWiring, type ProvisioningWiring } from "../src/provisioning-wiring.js";
import type { QaPorts } from "../src/qa-wiring.js";
import { createReportBinding } from "../src/reports-wiring.js";
import { buildSandbox } from "../src/sandbox-wiring.js";
import { buildScheduler } from "../src/scheduler-wiring.js";
import type { WebOptions } from "../src/web.js";
import { buildWebLoadContext } from "../src/web-context.js";

export const PUBLIC_URL = "http://localhost:8080";
export const ORIGIN = PUBLIC_URL;
const CLIENT_ID = "infra-plane-test";
const CLIENT_SECRET = "test-client-secret";

export interface Harness {
  readonly app: Hono<AppEnv>;
  readonly store: RecordStorePort;
  /** The tool gateway and registry the app reaches, set by `createApp` (spec 171). */
  readonly gatewayHolder: GatewayHolder;
  readonly identity: IdentityPort;
  readonly issuer: FakeIssuer;
  readonly hypervisor: FakeHypervisor;
  /** The shared inventory service the app serves (poll timers are unref'd; close() stops it). */
  readonly inventory: InventoryService;
  /** The write gate (task polls every 10 ms). */
  readonly gate: Gate;
  /** The backup service over the fake hypervisor (and the archive, when one was given). */
  readonly backups: BackupService;
  /** The scheduler service the app serves; its ticker runs only when `ticker` was asked for. */
  readonly scheduler: SchedulerService;
  /** The workload-runtime inventory, when the harness was started with one. */
  readonly runtime: RuntimeInventoryService | null;
  /** The agent runtime and run services the app serves; `agentRuns.poll()` is one follower tick. */
  readonly agent: { agentRuntimes: AgentRuntimeService; agentRuns: AgentRunService };
  /** The health service the app serves: the one given, or the one createApp built over the runtime. */
  readonly health: HealthService | null;
  /** Host hygiene (spec 048): the service, job kind and port, when the harness was given a port. */
  readonly hygiene: BuiltHygiene | null;
  /** Expiry watch (spec 065): the service, when the harness was given sources. */
  readonly expiry: ExpiryService | null;
  /** Restore drills (spec 049): the service, job kind and port, when the harness was given a port. */
  readonly drills: BuiltDrills | null;
  /** Provision a VM through IaC (spec 076): built when the config has a profile (IP_IAC=fake). */
  readonly provisioning: ProvisioningWiring | null;
  /** The audit service and console sessions the app serves (spec 062), for the websocket tests. */
  readonly audit: ReturnType<typeof createAuditService>;
  readonly consoleSessions: ConsoleSessions;
  /** The authorization service the app serves (`legacy` unless IP_AUTHZ=cedar was configured). */
  readonly authz: import("@infra-plane/core").AuthorizationService;
  readonly clock: () => Date;
  /** The audit span export the app serves (spec 123), with its in-memory `fake` exporter. */
  readonly auditExport: BuiltAuditExport;
  /** The credential broker built from the config (spec 115); its fakes are set under `IP_BROKER_*=fake`. */
  readonly credentials: BuiltCredentials;
  /** Moves the app clock (sessions, keys, probe cache) forward. */
  advance(ms: number): void;
  setStoreUp(up: boolean): void;
  /** Makes the backup service refuse proofs as a non-operator would be refused. */
  setBackupsNotOperator(on: boolean): void;
  audits(): Promise<AuditEntry[]>;
  verifyAudit(): ReturnType<ReturnType<typeof createAuditService>["verify"]>;
  close(): Promise<void>;
}

export const startHarness = async (
  opts: {
    web?: WebOptions | false;
    hypervisor?: FakeHypervisor;
    /**
     * Seconds a repeated successful read is not audited again (spec 101). Defaults to 0 here so
     * the many tests that assert on each read's row keep seeing one; production defaults to 600.
     */
    auditReadWindowSec?: number;
    qa?: QaPorts;
    /** An archive root to add as a second backup source. */
    archiveDir?: string;
    subjects?: SubjectsConfig;
    /** Workload-runtime hosts (spec 044); absent means the feature is off. */
    runtime?: RuntimeInventoryService;
    /** The health service (spec 045); absent means createApp builds one when a runtime is given. */
    health?: HealthService;
    /** The log service (spec 061); absent means the feature is off. */
    logs?: LogService;
    /** The storage service (spec 060); absent means the feature is off (routes answer 404). */
    storage?: StorageService;
    /** The host housekeeping service (spec 110); absent means the feature is off (routes answer 404). */
    housekeeping?: HousekeepingService;
    /**
     * The alert and detector services (spec 059), built over the harness's store and clock;
     * absent means the feature is off and every alert route answers 404.
     */
    alerts?: (ctx: { store: RecordStorePort; clock: () => Date; backups: BackupService }) => {
      alerts: AlertService;
      detectors?: DetectorService;
    };
    /** Expiry sources (spec 065); absent means expiry watch is off. */
    expirySources?: readonly ExpirySourcePort[];
    /** A host-facts port (spec 048); absent means host hygiene is off. */
    hygienePort?: HostFactsPort;
    /** The environment host access reads key variables from (spec 064); default: none set. */
    hostEnv?: Readonly<Record<string, string | undefined>>;
    /** Hosts-file entries host access treats as the baseline (spec 064); default: none. */
    hostFileTargets?: readonly import("@infra-plane/core").HostAccessFileTarget[];
    /**
     * A host-command port (spec 119); absent, `IP_RUNBOOK_COMMANDS=fake` in `configEnv` builds the
     * demo's, and otherwise host commands are off.
     */
    hostCommandPort?: import("@infra-plane/core").HostCommandPort;
    /** A certificate renewal port (spec 111); with `expirySources` it turns on `cert.renew` plans. */
    certRenewalPort?: import("@infra-plane/core").CertRenewalPort;
    /** A discovery service (spec 129); turns on the discovery routes, Inbox kind and plan actions. */
    discovery?: (ctx: {
      store: RecordStorePort;
      clock: () => Date;
      hypervisor: HypervisorPort;
    }) => import("@infra-plane/core").DiscoveryService;
    /** A host-actions port (spec 063); with `hygienePort` it turns on `host.patch` plans. */
    hostActionsPort?: import("@infra-plane/core").HostActionsPort;
    /** A drill-target port (spec 049); absent means restore drills are off. */
    drillPort?: import("@infra-plane/core").DrillTargetPort;
    /** An archive drill port (spec 082); reads archives from `archiveDir`. */
    drillArchivePort?: import("@infra-plane/core").DrillArchivePort;
    drillArchiveMaxGb?: number;
    /** Declared drill checks per subject (spec 067) and the environment secret references read. */
    drillDeclarations?: readonly import("../src/config.js").DrillSubjectEntry[];
    drillEnv?: Readonly<Record<string, string | undefined>>;
    /** The service catalog and its coverage matrix (spec 046); absent means no catalog. */
    catalog?: CatalogService;
    coverage?: CoverageService;
    /** The drift service (spec 056); absent means no desired-state source. */
    drift?: DriftService;
    /** Knowledge capture ports (spec 072); absent means createApp builds them from the config. */
    capture?: import("../src/capture-wiring.js").CaptureServices;
    /** The secret inventory (spec 057); absent means no secret source. */
    secrets?: SecretsService;
    /** Deploy runners and the declared sources they read (spec 058); absent means deploys are off. */
    deploy?: { runners: DeployRunners; desired: readonly DesiredStatePort[] };
    /** Proxy routes and DNS records (spec 074); absent means no instance is configured. */
    network?: (ctx: { store: RecordStorePort; clock: () => Date }) => NetworkService;
    /** A registry holding record operations: the confirmations service settles over it. */
    recordRegistry?: OperationRegistry;
    /** Start the scheduler's ticker (off by default so no test sees a run it did not ask for). */
    ticker?: boolean;
    /** IP_TIMEZONE for the harness config. */
    timeZone?: string;
    /** Media servers placed on entities (spec 062); absent means no transcode view. */
    media?: readonly MediaPlacement[];
    /** The disk ceiling the gate enforces (IP_DISK_CEILING_GIB). */
    diskCeilingGiB?: number;
    /** IP_AGENT_RUNTIME=fake: the scripted agent runtime is offered and configured (spec 052). */
    agentRuntime?: "fake";
    /** Extra config variables, such as IP_FAKE_SOURCE and IP_LLM_KIND for the demo eval set. */
    configEnv?: Record<string, string>;
    /** The demo MCP upstream (spec 077) the gateway talks to under IP_MCP_UPSTREAMS=fake. */
    mcpUpstreamFake?: import("@infra-plane/mcp-upstream-fake").FakeMcpUpstream;
    /** `fetch` the HTTP tool gateway of role `app` uses (spec 171); tests route it to a test gateway. */
    gatewayFetch?: typeof fetch;
    /** Cap on stored task-log lines per step (spec 051 reaches the truncated frame with it). */
    taskLogMaxLines?: number;
  } = {},
): Promise<Harness> => {
  const issuer = await startFakeIssuer({
    clients: [
      {
        clientId: CLIENT_ID,
        clientSecret: CLIENT_SECRET,
        redirectUris: [`${PUBLIC_URL}/auth/callback`],
        postLogoutRedirectUris: [`${PUBLIC_URL}/`],
      },
    ],
  });
  const config = loadConfig({
    IP_PUBLIC_URL: PUBLIC_URL,
    IP_DATABASE_URL: "postgres://unused@localhost/unused",
    IP_SESSION_SECRET: "test-session-secret-0123456789abcdef",
    IP_OIDC_ISSUER: issuer.issuer,
    IP_OIDC_CLIENT_ID: CLIENT_ID,
    IP_OIDC_CLIENT_SECRET: CLIENT_SECRET,
    IP_OIDC_OPERATOR_GROUP: FAKE_OPERATOR_GROUP,
    IP_OIDC_ALLOW_INSECURE_HTTP: "true",
    IP_HYPERVISOR: "fake",
    ...(opts.timeZone ? { IP_TIMEZONE: opts.timeZone } : {}),
    ...(opts.agentRuntime ? { IP_AGENT_RUNTIME: opts.agentRuntime } : {}),
    // The docs tools (spec 096) are off by default in harness tests so the pinned tool lists stay
    // stable; a test turns them on with `configEnv`.
    IP_APP_DOCS: "off",
    ...(opts.configEnv ?? {}),
  });
  const identity = await createOidcIdentity({
    issuerUrl: config.oidc.issuer,
    clientId: config.oidc.clientId,
    clientSecret: config.oidc.clientSecret,
    redirectUri: `${config.publicUrl}/auth/callback`,
    operatorGroup: FAKE_OPERATOR_GROUP,
    allowInsecureHttp: true,
  });

  const memory = createMemoryStore();
  let storeUp = true;
  const store: RecordStorePort = { ...memory, ping: async () => storeUp };

  let offset = 0;
  const clock = () => new Date(Date.now() + offset);
  const audit = createAuditService(store, clock, {
    readWindowSec: opts.auditReadWindowSec ?? 0,
  });

  const hypervisor = opts.hypervisor ?? createFakeHypervisor();
  const inventory = createInventoryService(hypervisor, { clock });
  const backupSources: BackupSourcePort[] = [
    createHypervisorBackupSource(hypervisor, { name: "hypervisor", clock }),
    ...(opts.archiveDir
      ? [createArchiveBackupSource({ name: "archive", root: opts.archiveDir, clock })]
      : []),
  ];
  let refuseNotOperator = false;
  const realBackups = createBackupService({
    sources: backupSources,
    inventory,
    subjectsConfig: opts.subjects ?? config.backup.subjectsConfig,
    store,
    clock,
    refreshSec: 3600,
  });
  // A session is always an operator's, so the not-operator refusal can only be reached through
  // the service: this wrapper lets a test make the service refuse as it would a non-operator.
  const backups: BackupService = {
    ...realBackups,
    recordProof: async (actor, key, input) => {
      if (refuseNotOperator)
        throw new GateError("not-operator", "only an operator may record a restore proof");
      return realBackups.recordProof(actor, key, input);
    },
  };
  const dependencyWiring = buildDependencies({
    inventory,
    runtime: opts.runtime ?? null,
    clock,
    sources: config.dependencySources,
  });
  const declared = opts.drillDeclarations ?? [];
  const drills =
    opts.drillPort || opts.drillArchivePort
      ? buildDrills(
          {
            ...config,
            drill: opts.drillPort
              ? {
                  source: "fake",
                  declarationsFile: null,
                  declarations: declared.filter((d) => d.subject.startsWith("vm:")),
                }
              : null,
            drillArchive: opts.drillArchivePort
              ? {
                  source: "fake",
                  maxGb: opts.drillArchiveMaxGb ?? 50,
                  declarationsFile: null,
                  declarations: declared.filter((d) => d.subject.startsWith("service:")),
                }
              : null,
          },
          {
            store,
            clock,
            ...(opts.drillPort ? { port: opts.drillPort } : {}),
            ...(opts.drillArchivePort ? { archivePort: opts.drillArchivePort } : {}),
            ...(opts.archiveDir ? { archiveDir: opts.archiveDir } : {}),
            ...(opts.drillEnv ? { env: opts.drillEnv } : {}),
          },
        )
      : null;
  const deployService = opts.deploy
    ? createDeployService({
        store,
        clock,
        runners: opts.deploy.runners,
        desired: opts.deploy.desired,
      })
    : null;
  const network = opts.network?.({ store, clock });
  // Provision a VM through IaC (spec 076): built from the config (IP_IAC), with the gate's apply family.
  const provisioning = buildProvisioningWiring(config, { store, clock, hypervisor });
  const backupSkip = buildBackupSkip({ config, store, hypervisor, clock });
  // The gateway the gate's ext family calls, reached late (spec 078); createApp sets it.
  const gatewayHolder: GatewayHolder = { current: undefined };
  // Authorization (spec 113): built over the harness store; the Cedar engine only when asked for.
  const authzBuilt = buildAuthorization(config, { store, audit, clock });
  authzBuilt.bind({ inventory, runtime: opts.runtime ?? null, catalog: () => opts.catalog });
  await authzBuilt.start();
  const authz = authzBuilt.service;
  const hostCommand = opts.hostCommandPort ?? buildHostCommand(config, { clock });
  const discovery = opts.discovery?.({ store, clock, hypervisor });
  const expiry = opts.expirySources
    ? createExpiryService({
        store,
        clock,
        sources: opts.expirySources,
        ...(opts.certRenewalPort
          ? { renewableItems: () => opts.certRenewalPort?.targets().map((t) => t.item) ?? [] }
          : {}),
      })
    : null;
  // The credential broker the config names (spec 115), shared by the gate and the app like start-up.
  const credentials = buildCredentials(config, { store, audit, clock });
  // The sandbox (spec 181): built from the configuration (IP_SANDBOX) like start-up.
  const sandbox = buildSandbox(config, { store, audit, clock, guard: passGuard, authz });
  const gate = createGate({
    credentials: credentials.service,
    ext: { gateway: () => gatewayHolder.current },
    store,
    hypervisor,
    audit,
    authz,
    clock,
    adapter: "fake",
    backupSkip,
    ...(config.backup.vmStorage !== undefined
      ? { backupDefaultStorage: config.backup.vmStorage }
      : {}),
    backupCompress: config.backup.compress,
    ...(config.backup.warnSizeBytes !== null
      ? { backupWarnBytes: config.backup.warnSizeBytes }
      : {}),
    ...(opts.deploy && deployService
      ? {
          stack: {
            runners: opts.deploy.runners,
            desired: opts.deploy.desired,
            journal: deployService,
            ...(sandbox ? { sandbox: sandbox.checks } : {}),
          },
        }
      : {}),
    ...(network ? { network: { network } } : {}),
    ...(provisioning ? { iac: { provisioning: provisioning.service } } : {}),
    pollMs: 10,
    ...(opts.diskCeilingGiB !== undefined ? { diskCeilingGiB: opts.diskCeilingGiB } : {}),
    ...(opts.taskLogMaxLines === undefined ? {} : { taskLogMaxLines: opts.taskLogMaxLines }),
    blastRadius: dependencyWiring.blastRadiusForPlan,
    ...(drills ? { drill: drills.gateOptions(backups) } : {}),
    ...(opts.runtime ? { runtimes: opts.runtime.runtimes() } : {}),
    ...(opts.storage ? { storage: opts.storage } : {}),
    ...(opts.housekeeping ? { housekeeping: { housekeeping: opts.housekeeping, pollMs: 5 } } : {}),
    ...(opts.hygienePort && opts.hostActionsPort
      ? { hostPatch: { actions: opts.hostActionsPort, facts: opts.hygienePort } }
      : {}),
    ...(hostCommand ? { hostCommand: { port: hostCommand } } : {}),
    ...(opts.certRenewalPort && expiry ? { cert: { port: opts.certRenewalPort, expiry } } : {}),
    ...(discovery ? { discovery: { discovery } } : {}),
    onApplied: () => {
      void inventory.refreshNow().catch(() => undefined);
      void backups.refreshNow().catch(() => undefined);
    },
  });
  await backups.refreshNow();
  const alertServices = opts.alerts?.({ store, clock, backups });
  const reportBinding = createReportBinding();
  const hygiene = opts.hygienePort
    ? buildHygiene(config, {
        clock,
        store,
        inventory,
        port: opts.hygienePort,
        ...(opts.hostActionsPort ? { actions: opts.hostActionsPort } : {}),
      })
    : null;
  // Scheduled drift checks (spec 073): built from the config (IP_IAC), the drift service and deploys.
  const driftChecks = buildDriftChecks(config, {
    store,
    clock,
    gate,
    ...(opts.drift ? { drift: opts.drift } : {}),
    ...(deployService ? { deploys: deployService } : {}),
    ...(opts.deploy ? { deployRunners: opts.deploy.runners } : {}),
    ...(provisioning ? { runners: provisioning.runners } : {}),
  });
  // Host access (spec 064): over the harness store, with the harness's own facts port for "test".
  const hostAccess = opts.hygienePort
    ? createHostAccessService({
        store,
        clock,
        readEnv: (n) => opts.hostEnv?.[n],
        ...(opts.hostFileTargets ? { fileTargets: opts.hostFileTargets } : {}),
      })
    : null;
  if (hostAccess && opts.hygienePort) hostAccess.bindFacts(opts.hygienePort);
  // Image updates (spec 075): built from the config (IP_IMAGE_UPDATES), the desired-state ports and
  // the demo model when IP_LLM_KIND=fake.
  const imageUpdates = buildImageUpdatesWiring(config, {
    store,
    clock,
    llm: config.llm?.kind === "fake" ? createDemoLlm({ answerDelayMs: 0, judgeDelayMs: 0 }) : null,
    desired: buildDesiredPorts(config, { catalog: () => undefined }),
    gate,
  });
  const scheduler = buildScheduler({
    jobServices: reportBinding.services,
    store,
    hypervisor,
    gate,
    safetyRule: config.safetySnapshots,
    backups,
    probes: opts.qa?.probes ?? {},
    clock,
    timeZone: config.timeZone,
    ...(hygiene ? { hygieneJob: hygiene.job } : {}),
    ...(expiry ? { expiryJob: createExpiryCollectJob(expiry) } : {}),
    ...(drills ? { drillJob: drills.job({ gate, backups }) } : {}),
    ...(driftChecks ? { driftCheckJob: driftChecks.job } : {}),
    ...(provisioning ? { provisioningJob: provisioning.job } : {}),
    ...(imageUpdates ? { imageUpdatesJob: imageUpdates.job } : {}),
    ...(credentials.job ? { credentialsJob: credentials.job } : {}),
  });
  const stopTicker = opts.ticker ? startTicker({ service: scheduler }) : () => undefined;
  const agent = buildAgentServices({
    config,
    store,
    clock,
    gate,
    agentKeys: createAgentKeyService(store, clock),
  });
  const consoleSessions = createConsoleSessions({ hypervisor, audit, clock });
  const auditExport = buildAuditExport({ store, clock, config });
  const app = createApp({
    sandboxBuilt: sandbox,
    auditExport: auditExport.service,
    authz,
    gatewayHolder,
    ...agent,
    consoleSessions,
    ...(opts.media ? { transcodes: createVmTranscodes({ placements: opts.media, clock }) } : {}),
    ...(opts.mcpUpstreamFake ? { mcpUpstreamFake: opts.mcpUpstreamFake } : {}),
    ...(opts.gatewayFetch ? { gatewayFetch: opts.gatewayFetch } : {}),
    config,
    store,
    identity,
    hypervisor,
    inventory,
    gate,
    backupSkip,
    backups,
    dependencyWiring,
    scheduler,
    reportBinding,
    audit,
    clock,
    credentials: credentials.service,
    ...(credentials.job ? { credentialsJob: credentials.job } : {}),
    ...(opts.runtime ? { runtime: opts.runtime } : {}),
    ...(opts.health ? { health: opts.health } : {}),
    ...(opts.logs ? { logs: opts.logs } : {}),
    ...(opts.storage ? { storage: opts.storage } : {}),
    ...(opts.housekeeping ? { housekeeping: opts.housekeeping } : {}),
    ...(alertServices ? { alerts: alertServices.alerts } : {}),
    ...(alertServices?.detectors ? { detectors: alertServices.detectors } : {}),
    ...(hygiene ? { hygiene: hygiene.service } : {}),
    ...(expiry ? { expiry } : {}),
    ...(hostAccess ? { hostAccess } : {}),
    ...(hostCommand ? { hostCommand } : {}),
    ...(opts.certRenewalPort ? { certRenewalPort: opts.certRenewalPort } : {}),
    ...(discovery ? { discovery } : {}),
    ...(drills ? { drills: drills.service } : {}),
    ...(opts.catalog ? { catalog: opts.catalog } : {}),
    ...(opts.coverage ? { coverage: opts.coverage } : {}),
    ...(opts.drift ? { drift: opts.drift } : {}),
    ...(driftChecks
      ? { driftChecks: driftChecks.service, reconciler: driftChecks.reconciler }
      : {}),
    ...(opts.secrets ? { secrets: opts.secrets } : {}),
    ...(deployService ? { deploys: deployService } : {}),
    ...(network ? { network } : {}),
    ...(provisioning
      ? {
          provisioning: provisioning.service,
          provisioningJob: provisioning.job,
          iacRunners: provisioning.runners,
        }
      : {}),
    ...(imageUpdates ? { imageUpdates: imageUpdates.service } : {}),
    ...(opts.qa ? { qa: opts.qa } : {}),
    ...(opts.capture ? { capture: opts.capture } : {}),
    ...(opts.recordRegistry
      ? {
          qaConfirmations: createQaConfirmations({
            store,
            registry: opts.recordRegistry,
            services: () =>
              ({
                store,
                hypervisor,
                audit,
                clock,
                inventory,
                gate,
              }) as unknown as OperationServices,
            clock,
          }),
        }
      : {}),
    // The UI is off by default so test-only routes added below are reachable; web.test.ts
    // turns it on with an injected handler.
    web: opts.web ?? false,
  });
  // A probe route standing in for the UI bridge (T037): exercises buildWebLoadContext.
  app.get("/__test/web-context", async (c) => {
    const ctx = buildWebLoadContext(c);
    return c.json({ identity: await ctx.identity(), csrfToken: await ctx.csrfToken() });
  });

  return {
    app,
    auditExport,
    gatewayHolder,
    store,
    identity,
    issuer,
    hypervisor,
    inventory,
    gate,
    authz,
    backups,
    scheduler,
    runtime: opts.runtime ?? null,
    agent,
    health: opts.health ?? null,
    hygiene,
    expiry,
    drills,
    provisioning,
    audit,
    consoleSessions,
    clock,
    credentials,
    advance: (ms) => {
      offset += ms;
    },
    setBackupsNotOperator: (on) => {
      refuseNotOperator = on;
    },
    setStoreUp: (up) => {
      storeUp = up;
    },
    audits: async () => {
      const out: AuditEntry[] = [];
      let cursor: string | null = null;
      do {
        const page = await memory.export("audit", cursor);
        out.push(...(page.items as AuditEntry[]));
        cursor = page.nextCursor;
      } while (cursor !== null);
      return out;
    },
    verifyAudit: () => audit.verify(),
    close: async () => {
      stopTicker();
      await gate.idle();
      backups.stop();
      inventory.stop();
      opts.runtime?.stop();
      opts.health?.stop();
      opts.storage?.stop();
      opts.housekeeping?.stop();
      await issuer.close();
    },
  };
};

/** Name=value pairs from a response's Set-Cookie headers (an empty value means deleted). */
export const setCookies = (res: Response): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const line of res.headers.getSetCookie()) {
    const [pair] = line.split(";");
    const eq = pair?.indexOf("=") ?? -1;
    if (pair && eq > 0) out[pair.slice(0, eq)] = pair.slice(eq + 1);
  }
  return out;
};

export interface SignIn {
  readonly status: number;
  readonly location: string | null;
  readonly cookie: string | undefined;
  readonly setCookieHeaders: string[];
  readonly body: string;
}

/** Drives the browser's part of the flow: sign-in → issuer (login_hint) → callback. */
export const signIn = async (h: Harness, loginHint: string, returnTo = "/vms"): Promise<SignIn> => {
  const start = await h.app.request(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  if (start.status !== 302) throw new Error(`sign-in start returned ${start.status}`);
  const signinCookie = setCookies(start).ip_signin;
  const authorize = new URL(start.headers.get("location") ?? "");
  authorize.searchParams.set("login_hint", loginHint);
  const atIssuer = await fetch(authorize, { redirect: "manual" });
  if (atIssuer.status !== 302) throw new Error(`issuer returned ${atIssuer.status}`);
  const callback = new URL(atIssuer.headers.get("location") ?? "");
  const res = await h.app.request(`${callback.pathname}${callback.search}`, {
    headers: { cookie: `ip_signin=${signinCookie}` },
  });
  return {
    status: res.status,
    location: res.headers.get("location"),
    cookie: setCookies(res).ip_session,
    setCookieHeaders: res.headers.getSetCookie(),
    body: await res.text(),
  };
};
