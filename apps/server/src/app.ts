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
  type AlertService,
  type AuthorizationService,
  type BackupService,
  type BackupSkipService,
  type CatalogService,
  CHAT_BASE_TOOL_SET,
  type ContextEngineService,
  type CoverageService,
  createAgentKeyService,
  createBackupSkipService,
  createConsoleSessions,
  createDocumentService,
  createGate,
  createGuardEvalStore,
  createGuardService,
  createHouseholdStatusService,
  createImageBumpProposer,
  createInboxService,
  createInventoryService,
  createKnowledgeService,
  createQa,
  createQaCapture,
  createQaConfirmations,
  createQaReview,
  createRunbookService,
  createStatusNoteService,
  createVmProposer,
  createVmResourcesService,
  createVmTranscodes,
  DEFAULT_AGENT_TOOL_SET,
  type DeployRunners,
  type DeployService,
  type DetectorService,
  type DrillService,
  type ExpiryService,
  type Gate,
  type GuardChain,
  type HealthService,
  type HousekeepingService,
  type HygieneService,
  type ImageUpdatesService,
  type InventoryService,
  type JobKind,
  type LlmProviderPort,
  type LogService,
  type NetworkService,
  type OperationServices,
  operationRegistry,
  type ProvisioningService,
  parseTokenKey,
  passGuard,
  type Qa,
  type RuntimeInventoryService,
  type StorageService,
  type ToolGatewayPort,
  withBundleGateErrors,
  withGateErrors,
} from "@infra-plane/core";
import { createGatewayHandler, createMcpHandler, type McpServices } from "@infra-plane/mcp";
import { createHttpToolGateway } from "@infra-plane/tool-gateway-http";
import { Hono } from "hono";
import { buildAgentServices } from "./agent-runtime-wiring.js";
import { type BuiltMonitoring, buildMonitoring } from "./alerts-wiring.js";
import { buildAuditExport } from "./audit-export-wiring.js";
import { type BuiltAuthorization, buildAuthorization } from "./authz-wiring.js";
import { buildBackupService } from "./backups-wiring.js";
import { buildCaptureServices } from "./capture-wiring.js";
import { buildCatalog, buildCoverage } from "./catalog-wiring.js";
import { buildCertRenewal } from "./cert-renewal-wiring.js";
import { type BuiltCredentials, buildCredentials } from "./credentials-wiring.js";
import { buildDependencies, type DependencyWiring } from "./dependencies-wiring.js";
import { buildDeployWiring } from "./deploy-wiring.js";
import { buildDiscoveryWiring, type DiscoveryWiring } from "./discovery-wiring.js";
import { buildDesiredPorts, buildDrift } from "./drift-wiring.js";
import { type BuiltDrills, buildDrills } from "./drill-wiring.js";
import { withEngines } from "./engines-wiring.js";
import { buildEntityNames } from "./entity-names.js";
import type { AppDeps, AppEnv, AppServices, GatewayHolder } from "./env.js";
import { configuredEvalAdapters, loadGuardCorpus } from "./eval-guard.js";
import { buildEvalDrafts, buildEvalMatrix, buildEvals } from "./evals-wiring.js";
import { type BuiltExpiry, buildExpiry } from "./expiry-wiring.js";
import { GATEWAY_INTERNAL_PREFIX, gatewayInternalRoutes } from "./gateway-internal.js";
import { mountDelegationJwks, mountProtectedResourceMetadata } from "./gateway-oauth.js";
import { createGatewayPolicy } from "./gateway-policy.js";
import { buildGateway } from "./gateway-wiring.js";
import { buildGuardChain } from "./guard-wiring.js";
import { type BuiltHostPorts, buildHostCommand, buildHostPorts } from "./host-wiring.js";
import { type BuiltHousekeeping, buildHousekeeping } from "./housekeeping-wiring.js";
import { buildHygiene } from "./hygiene-wiring.js";
import { hypervisorLabel } from "./hypervisor-label.js";
import { buildDriftChecks } from "./iac-wiring.js";
import { buildImageUpdatesWiring } from "./image-updates-wiring.js";
import { buildIncidents } from "./incidents-wiring.js";
import { buildKnowledgeGraph } from "./knowledge-graph-wiring.js";
import { buildLogs, withLogsSource } from "./logs-wiring.js";
import { buildMedia } from "./media-wiring.js";
import { buildMemory, buildMemoryPort } from "./memory-wiring.js";
import { cachedProbe, storeGuard, storeProbe } from "./middleware/store-guard.js";
import { buildNetworkWiring, type NetworkWiring } from "./network-wiring.js";
import { createPluginsService } from "./plugins-wiring.js";
import { buildProvisioningWiring, type ProvisioningWiring } from "./provisioning-wiring.js";
import { buildQaPorts, type QaPorts } from "./qa-wiring.js";
import { readiness } from "./readiness.js";
import { buildReports, buildTimeline } from "./reports-wiring.js";
import { buildRetrospective } from "./retrospective-wiring.js";
import { buildRuntime } from "./runtime-wiring.js";
import { type BuiltSandbox, buildSandbox } from "./sandbox-wiring.js";
import { buildScheduler } from "./scheduler-wiring.js";
import { buildSecrets } from "./secrets-wiring.js";
import { type BuiltStorage, buildStorage } from "./storage-wiring.js";
import { createSessionSubjectTokens } from "./subject-tokens.js";
import { mountWeb } from "./web.js";
import { withWikis } from "./wikis-wiring.js";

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
/**
 * The backup skip list (spec 081): the file is the baseline, app records overlay it. The gate
 * checks it on every backup plan; the settings page reads each entry's disk state through it.
 */
export const buildBackupSkip = (
  deps: Pick<AppDeps, "config" | "store" | "hypervisor" | "clock">,
): BackupSkipService =>
  createBackupSkipService({
    store: deps.store,
    clock: deps.clock,
    fileEntries: deps.config.backup.skipEntries,
    readDisks: async (vmid) => {
      const read = deps.hypervisor.backupDisks;
      if (!read) return null;
      const vm = (await deps.hypervisor.listVms()).find((v) => v.ref.vmid === vmid);
      return vm ? read.call(deps.hypervisor, vm.ref) : null;
    },
  });

export const buildDomainServices = (
  deps: Pick<
    AppDeps,
    | "config"
    | "store"
    | "hypervisor"
    | "audit"
    | "clock"
    | "inventory"
    | "backupSkip"
    | "runtime"
    | "health"
    | "storage"
    | "housekeeping"
    | "expiry"
    | "dependencyWiring"
    | "alerts"
    | "detectors"
    | "network"
    | "provisioning"
    | "iacRunners"
    | "credentials"
  > & {
    readonly drillPort?: import("@infra-plane/core").DrillTargetPort;
    /** A sandbox port to use in place of the configured one (tests; spec 181). */
    readonly sandboxPort?: import("@infra-plane/core").SandboxPort;
    /** The guard the sandbox screens exec output with (spec 181 D5); absent: nothing is screened. */
    readonly guardChain?: import("@infra-plane/core").GuardPort;
    readonly hostPorts?: BuiltHostPorts | null;
    /** The authorization service the gate asks (spec 113); absent: the gate's own rules only. */
    readonly authz?: AuthorizationService;
    /** The runbook host-command port (spec 119); undefined builds it from the configuration. */
    readonly hostCommand?: import("@infra-plane/core").HostCommandPort | null;
    /** The certificate renewal port (spec 111); undefined builds it from the configuration. */
    readonly certRenewalPort?: import("@infra-plane/core").CertRenewalPort | null;
    /** The discovery wiring (spec 129); undefined builds it from the configuration. */
    readonly discoveryWiring?: DiscoveryWiring | null;
    /** The catalog, reached late: the network service resolves targets through it (spec 074). */
    readonly catalogHolder?: { current: CatalogService | undefined };
    /** The gateway, reached late: the gate's `ext` family calls it (spec 078). */
    readonly gatewayHolder?: GatewayHolder;
  },
): {
  inventory: InventoryService;
  gate: Gate;
  /** The backup skip list (spec 081), shared by the gate and the settings routes. */
  backupSkip: BackupSkipService;
  backups: BackupService;
  /** Null when no runtime is configured. Start-up starts and stops it. */
  runtime: RuntimeInventoryService | null;
  /** Null when no health source and no runtime is configured. Start-up starts and stops it. */
  health: HealthService | null;
  /** The monitoring built here (health, alerts, detectors); null when `deps.health` was given. */
  monitoring: BuiltMonitoring | null;
  /** Null when no storage is configured. Start-up starts and stops it. */
  storage: StorageService | null;
  /** The storage adapters built here, for the demo control ports; absent when `deps.storage` was given. */
  builtStorage: BuiltStorage | null;
  /** Null when no host housekeeping is configured (spec 110). Start-up starts and stops it. */
  housekeeping: HousekeepingService | null;
  /** Null when IP_SANDBOX is unset (spec 181). Start-up runs its reaper once and then ticks it. */
  sandbox: BuiltSandbox | null;
  /** Null when no expiry source is configured (spec 065). Start-up seeds its schedule. */
  expiry: ExpiryService | null;
  /** The expiry sources built here, for the demo control port and the `expiry.collect` job kind. */
  builtExpiry: BuiltExpiry | null;
  /** The dependency map (spec 055); hand it to createApp so the catalog is bound to it. */
  dependencyWiring: DependencyWiring;
  /** Null when alerts are not configured. Start-up starts and stops it. */
  alerts: AlertService | null;
  detectors: DetectorService | null;
  /** Null when restore drills are not configured (spec 049). Start-up checks its pool. */
  drills: BuiltDrills | null;
  /** The `drill.propose` job kind; null when drills are not configured. */
  drillJob: JobKind | null;
  /** The host-facts and host-actions ports (spec 063), shared by the gate and hygiene; null without hygiene. */
  hostPorts: BuiltHostPorts | null;
  /** The runbook host-command port (spec 119, ADR-0075); null when IP_RUNBOOK_COMMANDS is unset. */
  hostCommand: import("@infra-plane/core").HostCommandPort | null;
  /** The certificate renewal port (spec 111, ADR-0094); null when IP_CERT_RENEWAL is unset. */
  certRenewal: import("@infra-plane/core").CertRenewalPort | null;
  /** Null when network discovery is not configured (spec 129). Start-up starts and stops its service. */
  discovery: DiscoveryWiring | null;
  /** Null when no deploy runner is configured (spec 058). */
  deploys: DeployService | null;
  /** Null when no proxy or DNS instance is configured (spec 074). */
  network: NetworkWiring | null;
  /** Null when no provisioning profile is configured (spec 076). */
  provisioning: ProvisioningWiring | null;
  /** The deploy runners, for each stack's check mode (spec 073); null with `deploys`. */
  deployRunners: DeployRunners | null;
  /** The credential broker (spec 115); null when `deps.credentials` was given. Start-up registers its job. */
  credentials: BuiltCredentials | null;
} => {
  const runtime =
    deps.runtime ?? buildRuntime(deps.config, { clock: deps.clock })?.inventory ?? null;
  const inventory =
    deps.inventory ?? createInventoryService(deps.hypervisor, { clock: deps.clock });
  const dependencyWiring =
    deps.dependencyWiring ??
    buildDependencies({
      inventory,
      runtime,
      clock: deps.clock,
      sources: deps.config.dependencySources,
    });
  const backups = buildBackupService({
    config: deps.config,
    store: deps.store,
    hypervisor: deps.hypervisor,
    inventory,
    clock: deps.clock,
  });
  // Storage reads the health report's host metrics (VM disk use) and is a check source of the
  // health service, so each is handed to the other late (the metrics getter below).
  let healthRef: HealthService | null = null;
  const builtStorage = deps.storage
    ? null
    : buildStorage(deps.config, {
        clock: deps.clock,
        store: deps.store,
        vms: inventory,
        vmMetrics: () => healthRef?.report().metrics ?? [],
      });
  const storage = deps.storage ?? builtStorage?.service ?? null;
  // Host housekeeping (spec 110): a check source of the health service and the gate's `node` family.
  const builtHousekeeping: BuiltHousekeeping | null = deps.housekeeping
    ? null
    : buildHousekeeping(deps.config, {
        clock: deps.clock,
        intervalMs: (deps.config.health?.pollSeconds ?? 60) * 1000,
      });
  const housekeeping = deps.housekeeping ?? builtHousekeeping?.service ?? null;
  // Expiry watch (spec 065): the sources, their service and the collect job kind.
  // The renewal port is built after the host-command port, so the expiry report reads it late.
  const certHolder: { current: import("@infra-plane/core").CertRenewalPort | null } = {
    current: null,
  };
  const builtExpiry = deps.expiry
    ? null
    : buildExpiry(deps.config, {
        clock: deps.clock,
        store: deps.store,
        inventory,
        renewableItems: () => certHolder.current?.targets().map((t) => t.item) ?? [],
      });
  const expiry = deps.expiry ?? builtExpiry?.service ?? null;
  const monitoring =
    deps.health && (deps.alerts || deps.config.alerts === null)
      ? null
      : buildMonitoring(deps.config, {
          clock: deps.clock,
          store: deps.store,
          backups,
          vms: inventory,
          hypervisor: deps.hypervisor,
          ...(expiry ? { expiry } : {}),
          ...(runtime ? { runtime } : {}),
          ...(storage ? { storage } : {}),
          ...(housekeeping ? { housekeeping } : {}),
        });
  const health = deps.health ?? monitoring?.health?.service ?? null;
  healthRef = health;
  const alerts = deps.alerts ?? monitoring?.alerts ?? null;
  const detectors = deps.detectors ?? monitoring?.detectors ?? null;
  const hostPorts =
    deps.hostPorts === undefined
      ? buildHostPorts(deps.config, { clock: deps.clock, store: deps.store })
      : deps.hostPorts;
  const hostCommand =
    deps.hostCommand === undefined
      ? buildHostCommand(deps.config, {
          clock: deps.clock,
          hostAccess: hostPorts?.hostAccess,
        })
      : deps.hostCommand;
  // Certificate renewal (spec 111): runs the declared commands over the host-command port.
  const certRenewal =
    deps.certRenewalPort === undefined
      ? buildCertRenewal(deps.config, {
          clock: deps.clock,
          hostCommand,
          expiryFakes: builtExpiry?.fakes ?? [],
        })
      : deps.certRenewalPort;
  certHolder.current = certRenewal;
  const sandbox = buildSandbox(deps.config, {
    store: deps.store,
    audit: deps.audit,
    clock: deps.clock,
    guard: deps.guardChain ?? passGuard,
    ...(deps.authz ? { authz: deps.authz } : {}),
    ...(hostPorts ? { hostAccess: hostPorts.hostAccess } : {}),
    ...(deps.sandboxPort ? { port: deps.sandboxPort } : {}),
  });
  const drills = buildDrills(deps.config, {
    store: deps.store,
    clock: deps.clock,
    ...(deps.drillPort ? { port: deps.drillPort } : {}),
    ...(hostPorts ? { hostAccess: hostPorts.hostAccess } : {}),
  });
  // Deploy runners (spec 058): the gate's stack family and the deploy records share them.
  const deployWiring = buildDeployWiring(deps.config, { store: deps.store, clock: deps.clock });
  // Proxy routes and DNS records (spec 074): the gate's network family and the service share one.
  const holder = deps.catalogHolder;
  const networkWiring =
    deps.network === undefined
      ? buildNetworkWiring(deps.config, {
          store: deps.store,
          clock: deps.clock,
          catalog: () => holder?.current,
          ...(hostPorts ? { hostAccess: hostPorts.hostAccess } : {}),
        })
      : null;
  // Provision a VM through IaC (spec 076): the gate's `iac` family applies through the same service.
  const provisioningWiring = deps.provisioning
    ? null
    : buildProvisioningWiring(deps.config, {
        store: deps.store,
        clock: deps.clock,
        hypervisor: deps.hypervisor,
        ...(deps.iacRunners ? { runners: deps.iacRunners } : {}),
      });
  const provisioningService = deps.provisioning ?? provisioningWiring?.service;
  const discovery =
    deps.discoveryWiring === undefined
      ? buildDiscoveryWiring(deps.config, {
          store: deps.store,
          clock: deps.clock,
          hypervisor: deps.hypervisor,
          runtime,
          hostAccess: hostPorts?.hostAccess,
          network: networkWiring?.service ?? null,
          catalog: () => holder?.current,
        })
      : deps.discoveryWiring;
  const backupSkip = deps.backupSkip ?? buildBackupSkip(deps);
  // Credential broker (spec 115): one service for the gate's applies, the forge ports and Settings.
  const builtCredentials = deps.credentials
    ? null
    : buildCredentials(deps.config, { store: deps.store, audit: deps.audit, clock: deps.clock });
  const credentialService = deps.credentials ?? builtCredentials?.service;
  const gate = createGate({
    store: deps.store,
    hypervisor: deps.hypervisor,
    ...(credentialService ? { credentials: credentialService } : {}),
    backupSkip,
    audit: deps.audit,
    clock: deps.clock,
    timeZone: deps.config.timeZone,
    ...(deps.authz ? { authz: deps.authz } : {}),
    adapter: deps.config.hypervisor.kind,
    ...(deployWiring
      ? { stack: sandbox ? { ...deployWiring.stack, sandbox: sandbox.checks } : deployWiring.stack }
      : {}),
    ...(networkWiring
      ? {
          network: sandbox
            ? { ...networkWiring.gate, sandbox: sandbox.checks }
            : networkWiring.gate,
        }
      : {}),
    ...(provisioningService
      ? {
          iac: {
            provisioning: provisioningService,
            ...(sandbox ? { sandbox: sandbox.checks } : {}),
          },
        }
      : {}),
    ...(deps.gatewayHolder ? { ext: { gateway: () => deps.gatewayHolder?.current } } : {}),
    planTtlMinutes: deps.config.planTtlMinutes,
    ...(deps.config.diskCeilingGiB !== null ? { diskCeilingGiB: deps.config.diskCeilingGiB } : {}),
    ...(deps.config.backup.vmStorage !== undefined
      ? { backupDefaultStorage: deps.config.backup.vmStorage }
      : {}),
    backupStepDeadlineMs: deps.config.backup.stepDeadlineMs,
    backupCompress: deps.config.backup.compress,
    ...(deps.config.backup.warnSizeBytes !== null
      ? { backupWarnBytes: deps.config.backup.warnSizeBytes }
      : {}),
    ...(runtime ? { runtimes: runtime.runtimes() } : {}),
    ...(storage ? { storage } : {}),
    ...(housekeeping ? { housekeeping: { housekeeping } } : {}),
    // Each plan stores the blast radius it was made with (spec 055).
    blastRadius: dependencyWiring.blastRadiusForPlan,
    ...(drills ? { drill: drills.gateOptions(backups) } : {}),
    ...(hostPorts ? { hostPatch: { actions: hostPorts.actions, facts: hostPorts.facts } } : {}),
    ...(hostCommand ? { hostCommand: { port: hostCommand } } : {}),
    ...(certRenewal && expiry ? { cert: { port: certRenewal, expiry } } : {}),
    ...(discovery ? { discovery: { discovery: discovery.service } } : {}),
    onApplied: () => {
      void inventory.refreshNow().catch(() => undefined);
      void backups.refreshNow().catch(() => undefined);
      void runtime?.refreshNow().catch(() => undefined);
    },
  });
  return {
    inventory,
    gate,
    backupSkip,
    backups,
    runtime,
    health,
    monitoring,
    storage,
    builtStorage,
    housekeeping,
    sandbox,
    expiry,
    builtExpiry,
    dependencyWiring,
    alerts,
    detectors,
    drills,
    drillJob: drills ? drills.job({ gate, backups }) : null,
    hostPorts,
    hostCommand,
    certRenewal,
    discovery,
    deploys: deployWiring?.service ?? null,
    network: networkWiring,
    provisioning: provisioningWiring,
    deployRunners: deployWiring?.runners ?? null,
    credentials: builtCredentials,
  };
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
  /** Names the estate knows, for entity-aware retrieval (spec 091). */
  entityNames?: () => Promise<readonly string[]>,
  /** The guard chain (spec 173); a chain with no adapters, or none, leaves the turn unguarded. */
  guard?: GuardChain,
): Qa =>
  createQa({
    ...(entityNames ? { entityNames } : {}),
    ...(guard?.enabled ? { guard } : {}),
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
    onJudgeUnparsed: ({ answerId, handle, empty, reply }) =>
      console.warn(
        `level-3 judge reply not understood: answer ${answerId}, ${handle}, ${
          empty ? "empty" : JSON.stringify(reply)
        }`,
      ),
  });

export const createApp = (deps: AppDeps): Hono<AppEnv> => {
  // Authorization (spec 113): handed in by start-up, or built from the configuration (tests). The
  // gate below asks it, so it exists before the gate does; the tree it reads is bound afterwards.
  const builtAuthz = deps.authz ? null : buildAuthorization(deps.config, deps);
  const authz: AuthorizationService = deps.authz ?? (builtAuthz as BuiltAuthorization).service;
  const catalogHolder: { current: CatalogService | undefined } = deps.catalogHolder ?? {
    current: undefined,
  };
  const gatewayHolder: GatewayHolder = deps.gatewayHolder ?? { current: undefined };
  // The guard (spec 173): one chain for the chat turn and the gateway. Its llm-judge adapter asks
  // the model router, which is built later, so it reads it at each call.
  const guardLlm: { current: LlmProviderPort | null } = { current: null };
  const guardChain: GuardChain =
    deps.guard ?? buildGuardChain(deps.config.guard, { llm: () => guardLlm.current });
  const domain: {
    backupSkip?: BackupSkipService;
    inventory: InventoryService;
    gate: Gate;
    backups?: BackupService;
    runtime?: RuntimeInventoryService | null;
    health?: HealthService | null;
    storage?: StorageService | null;
    housekeeping?: HousekeepingService | null;
    sandbox?: BuiltSandbox | null;
    expiry?: ExpiryService | null;
    builtExpiry?: BuiltExpiry | null;
    dependencyWiring?: DependencyWiring;
    alerts?: AlertService | null;
    detectors?: DetectorService | null;
    drills?: BuiltDrills | null;
    drillJob?: JobKind | null;
    hostPorts?: BuiltHostPorts | null;
    hostCommand?: import("@infra-plane/core").HostCommandPort | null;
    certRenewal?: import("@infra-plane/core").CertRenewalPort | null;
    discovery?: DiscoveryWiring | null;
    deploys?: DeployService | null;
    network?: NetworkWiring | null;
    provisioning?: ProvisioningWiring | null;
    deployRunners?: DeployRunners | null;
    credentials?: BuiltCredentials | null;
  } =
    deps.inventory && deps.gate
      ? { inventory: deps.inventory, gate: deps.gate }
      : buildDomainServices({
          ...deps,
          authz,
          catalogHolder,
          gatewayHolder,
          guardChain: guardChain.enabled ? guardChain : passGuard,
        });
  const runtime = deps.runtime ?? domain.runtime ?? null;
  const sandbox = deps.sandboxBuilt ?? domain.sandbox ?? null;
  const storage = deps.storage ?? domain.storage ?? null;
  const housekeeping = deps.housekeeping ?? domain.housekeeping ?? null;
  const expiry: ExpiryService | undefined = deps.expiry ?? domain.expiry ?? undefined;
  const dependencyWiring =
    deps.dependencyWiring ??
    domain.dependencyWiring ??
    buildDependencies({
      inventory: domain.inventory,
      runtime,
      clock: deps.clock,
      sources: deps.config.dependencySources,
    });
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
  // Desired vs actual (spec 056): the catalog source reads the catalog service, which is built
  // below (it reads the Inbox, which reads drift), so it is reached through a reference.
  let catalogRef: CatalogService | undefined;
  const drift =
    deps.drift ??
    buildDrift(deps.config, {
      clock: deps.clock,
      ...(runtime ? { runtime } : {}),
      catalog: () => catalogRef,
    }) ??
    undefined;
  // Secret inventory (spec 057): stack-refs reads the same desired-state sources, and the catalog
  // resolves a service to its stack, so both are reached through the references above.
  const secrets =
    deps.secrets ??
    buildSecrets(deps.config, {
      clock: deps.clock,
      desired: () => buildDesiredPorts(deps.config, { catalog: () => catalogRef }),
      catalog: () => catalogRef,
    }) ??
    undefined;
  // Proxy routes and DNS records (spec 074): handed in, built with the gate, or built here.
  const network: NetworkService | undefined =
    deps.network ??
    domain.network?.service ??
    buildNetworkWiring(deps.config, {
      store: deps.store,
      clock: deps.clock,
      catalog: () => catalogRef,
      ...(domain.hostPorts ? { hostAccess: domain.hostPorts.hostAccess } : {}),
    })?.service ??
    undefined;
  // Deploy records and runners (spec 058): handed in, built with the gate, or built here.
  const localDeploy =
    (deps.deploys ?? domain.deploys)
      ? null
      : buildDeployWiring(deps.config, {
          store: deps.store,
          clock: deps.clock,
          catalog: () => catalogRef,
        });
  const deploys: DeployService | undefined =
    deps.deploys ?? domain.deploys ?? localDeploy?.service ?? undefined;
  const deployRunners =
    deps.deployRunners ?? domain.deployRunners ?? localDeploy?.runners ?? undefined;
  // Provision a VM through IaC (spec 076): handed in, built with the gate, or built here (then
  // without the gate's apply family, which only the gate that was built with it has).
  const localProvisioning =
    deps.provisioning || domain.provisioning
      ? null
      : buildProvisioningWiring(deps.config, {
          store: deps.store,
          clock: deps.clock,
          hypervisor: deps.hypervisor,
          ...(deps.iacRunners ? { runners: deps.iacRunners } : {}),
        });
  const provisioning: ProvisioningService | undefined =
    deps.provisioning ?? domain.provisioning?.service ?? localProvisioning?.service;
  const provisioningJob: JobKind | undefined =
    deps.provisioningJob ?? domain.provisioning?.job ?? localProvisioning?.job;
  const iacRunners =
    deps.iacRunners ?? domain.provisioning?.runners ?? localProvisioning?.runners ?? undefined;
  // Scheduled drift checks (spec 073): handed in, or built over the drift, deploy and IaC ports.
  const builtDriftChecks =
    deps.driftChecks && deps.reconciler
      ? null
      : buildDriftChecks(deps.config, {
          store: deps.store,
          clock: deps.clock,
          gate: deps.gate ?? domain.gate,
          ...(drift ? { drift } : {}),
          ...(deploys ? { deploys } : {}),
          ...(deployRunners ? { deployRunners } : {}),
          ...(iacRunners ? { runners: iacRunners } : {}),
        });
  const driftChecks = deps.driftChecks ?? builtDriftChecks?.service;
  const reconciler = deps.reconciler ?? builtDriftChecks?.reconciler;
  const driftCheckJob = deps.driftCheckJob ?? builtDriftChecks?.job;
  const runbookHostCommand = domain.hostCommand ?? deps.hostCommand ?? null;
  const certRenewal = deps.certRenewalPort ?? domain.certRenewal ?? null;
  const discoveryWiring = deps.discoveryWiring ?? domain.discovery ?? null;
  const discovery = deps.discovery ?? discoveryWiring?.service;
  const known = deps.health ?? domain.health;
  const monitoring =
    known !== undefined || domain.health === null
      ? null
      : buildMonitoring(deps.config, {
          clock: deps.clock,
          store: deps.store,
          backups,
          vms: domain.inventory,
          hypervisor: deps.hypervisor,
          ...(runtime ? { runtime } : {}),
          ...(storage ? { storage } : {}),
          ...(housekeeping ? { housekeeping } : {}),
          ...(expiry ? { expiry } : {}),
        });
  const health = deps.health ?? domain.health ?? monitoring?.health?.service ?? null;
  const alerts = deps.alerts ?? domain.alerts ?? monitoring?.alerts ?? null;
  const detectors = deps.detectors ?? domain.detectors ?? monitoring?.detectors ?? null;
  const drills: DrillService | undefined = deps.drills ?? domain.drills?.service;
  const drillJob: JobKind | undefined = deps.drillJob ?? domain.drillJob ?? undefined;
  const networkJob: JobKind | undefined =
    deps.networkJob ?? (domain.network ? domain.network.job : undefined);
  // Image updates (spec 075): handed in, or built over the desired-state ports, the model and the gate.
  // The model is the Q&A ports' (the demo's fake or the configured one), so the Q&A ports come first.
  // The memory wiki (spec 179): the adapter IP_MEMORY names, shared with the Q&A source and the
  // service; null with IP_MEMORY unset, and then nothing below is built or offered.
  const memoryPort = deps.memoryPort ?? buildMemoryPort(deps.config.memory);
  const memory = buildMemory({
    config: deps.config.memory,
    port: memoryPort,
    clock: deps.clock,
    audit: deps.audit,
    guard: guardChain.enabled ? guardChain : null,
  });
  if (memory && deps.memoryHolder) deps.memoryHolder.current = memory.tick;
  const qaBase =
    deps.qa ??
    buildQaPorts(
      deps.config,
      deps.hypervisor,
      undefined,
      backups,
      runtime ?? undefined,
      health ?? undefined,
      storage ?? undefined,
      alerts ? { service: alerts, ...(detectors ? { detectors } : {}) } : undefined,
      { store: deps.store, clock: deps.clock },
      memoryPort ?? undefined,
    );
  // Model settings the app holds (spec 122): read when this function built the ports; start-up
  // that hands in its own ports has loaded them already.
  if (!deps.qa) void qaBase.models?.load().catch(() => undefined);
  const builtImageUpdates = deps.imageUpdates
    ? null
    : buildImageUpdatesWiring(deps.config, {
        store: deps.store,
        clock: deps.clock,
        llm: qaBase.llm,
        desired: buildDesiredPorts(deps.config, { catalog: () => catalogRef }),
        gate: deps.gate ?? domain.gate,
      });
  const imageUpdates: ImageUpdatesService | undefined =
    deps.imageUpdates ?? builtImageUpdates?.service;
  const imageUpdatesJob: JobKind | undefined = deps.imageUpdatesJob ?? builtImageUpdates?.job;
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
        // The facts port the write gate shares, so a patch and the hygiene view see one host state.
        ...(domain.hostPorts
          ? { port: domain.hostPorts.facts, actions: domain.hostPorts.actions }
          : {}),
      });
  const hygiene: HygieneService | undefined = deps.hygiene ?? builtHygiene?.service;
  const hostAccess = deps.hostAccess ?? domain.hostPorts?.hostAccess;
  // Operators' refresh tokens (spec 180 D7): sealed under a key read by variable name; off unless
  // IP_OIDC_KEEP_REFRESH_TOKEN=on. The Keycloak delegation adapter reads them through this port.
  const tokenKeyEnv = deps.config.oidc.tokenKeyEnv;
  const sessionTokenKey = tokenKeyEnv ? parseTokenKey(process.env[tokenKeyEnv] ?? "") : null;
  const subjectTokens =
    sessionTokenKey && deps.config.oidc.keepRefreshToken
      ? createSessionSubjectTokens({
          store: deps.store,
          identity: deps.identity,
          key: sessionTokenKey,
          clock: deps.clock,
        })
      : undefined;
  const gateway =
    deps.gatewayService ??
    buildGateway(deps.config, {
      ...(subjectTokens ? { subjectTokens } : {}),
      clock: deps.clock,
      store: deps.store,
      audit: deps.audit,
      agentKeys,
      policy: createGatewayPolicy(authz),
      ...(guardChain.enabled ? { guard: guardChain } : {}),
      ...(deps.mcpUpstreamFake ? { fake: deps.mcpUpstreamFake } : {}),
    });
  // Role `app` reaches the gateway over HTTP; `all` uses it in process (spec 171 D6). The upstream
  // registry is always in process over the shared store: it is a library, and the records are
  // shared in stage 2.
  const role = deps.config.role;
  const httpGateway =
    role === "app"
      ? createHttpToolGateway({
          baseUrl: deps.config.gateway.url ?? "",
          token: deps.config.gateway.token ?? "",
          timeoutMs: deps.config.gateway.timeoutMs,
          ...(deps.gatewayFetch ? { fetch: deps.gatewayFetch } : {}),
        })
      : undefined;
  const toolGateway: ToolGatewayPort = httpGateway ?? gateway;
  const gatewayAdmin = withGateErrors(gateway.upstreams);
  const gatewayBundles = gateway.bundles ? withBundleGateErrors(gateway.bundles) : undefined;
  gatewayHolder.current = toolGateway;
  gatewayHolder.admin = gatewayAdmin;
  // The engines are built after the Inbox; the Inbox reads them through this holder (spec 085).
  const enginesHolder: { current: ContextEngineService | undefined } = { current: undefined };
  const inbox =
    deps.inbox ??
    createInboxService({
      engines: { unreachable: async () => (await enginesHolder.current?.unreachable()) ?? [] },
      store: deps.store,
      clock: deps.clock,
      backups,
      inventory: domain.inventory,
      hypervisorLabel: hypervisorLabel(deps.config),
      runs: agent.agentRuns,
      ...(health ? { health } : {}),
      ...(storage ? { storage } : {}),
      ...(drift ? { drift } : {}),
      ...(driftChecks ? { driftChecks } : {}),
      ...(secrets ? { secrets } : {}),
      ...(deploys ? { deploys } : {}),
      ...(network ? { network } : {}),
      ...(provisioning ? { provisioning } : {}),
      ...(imageUpdates ? { imageUpdates } : {}),
      ...(hygiene ? { hygiene } : {}),
      ...(expiry ? { expiry } : {}),
      ...(drills ? { drills } : {}),
      ...(sandbox ? { sandbox: sandbox.service } : {}),
      ...(discovery ? { discovery } : {}),
      incidentSuggestAfterMs: deps.config.incident.suggestAfterMinutes * 60_000,
      ...(memory ? { memory: memory.service } : {}),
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
        ...(expiry ? { expiry } : {}),
      });
  const catalog: CatalogService | undefined = deps.catalog ?? builtCatalog?.catalog;
  catalogRef = catalog;
  catalogHolder.current = catalog;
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
          ...(expiry ? { expiry } : {}),
        })
      : undefined);
  dependencyWiring.bindCatalog(catalog);
  const credentials = deps.credentials ?? domain.credentials?.service;
  const capture =
    deps.capture ?? buildCaptureServices(deps.config, credentials ? { credentials } : {});
  // Incidents (spec 066): handed in by start-up, or built here over the Inbox and the model.
  const builtIncidents = deps.incidents
    ? null
    : buildIncidents(deps.config, {
        store: deps.store,
        clock: deps.clock,
        audit: deps.audit,
        inbox,
        llm: qaBase.llm,
        knowledgeStore: capture.knowledgeStore,
      });
  const incidents =
    deps.incidents ?? (builtIncidents as NonNullable<typeof builtIncidents>).service;
  const incidentJob = deps.incidentJob ?? builtIncidents?.job;
  // D4: a new alert group on an entity of an open incident joins it.
  alerts?.onGroupOpened((g) => incidents.joinGroup(g));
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
  const qaPorts = withWikis(
    withEngines(
      deps.qa
        ? qaBase
        : withLogsSource(qaBase, builtLogs, {
            clock: deps.clock,
            uiBaseUrl: deps.config.publicUrl,
          }),
      {
        store: deps.store,
        clock: deps.clock,
        timeZone: deps.config.timeZone,
        limits: deps.config.engineLimits,
      },
    ),
    { store: deps.store, clock: deps.clock, config: deps.config },
  );
  // Start-up awaits this itself; here the records are layered over the file's wikis as soon as
  // the store answers, and the settings routes read them again on every call.
  guardLlm.current = qaPorts.llm;
  void qaPorts.wikiConfig?.refresh().catch(() => undefined);
  // The audit span export settings: start-up builds and shares one; otherwise built here.
  const auditExport =
    deps.auditExport ??
    buildAuditExport({ store: deps.store, clock: deps.clock, config: deps.config }).service;
  void auditExport.refresh().catch(() => undefined);
  enginesHolder.current = qaPorts.engineService;
  const timeline = buildTimeline(
    deps.store,
    backups,
    alerts !== null,
    deploys,
    network,
    provisioning,
    imageUpdates,
    qaPorts.engineService,
    discovery !== undefined,
  );
  // VM resource views, media-server transcodes and operator console sessions (spec 062).
  const vmResources =
    deps.vmResources ??
    createVmResourcesService({ hypervisor: deps.hypervisor, clock: deps.clock });
  const placements = deps.transcodes ? null : buildMedia(deps.config, { clock: deps.clock });
  const transcodes =
    deps.transcodes ??
    (placements
      ? createVmTranscodes({
          placements,
          clock: deps.clock,
          ...(runtime ? { runtime } : {}),
        })
      : undefined);
  const consoleSessions =
    deps.consoleSessions ??
    createConsoleSessions({ hypervisor: deps.hypervisor, audit: deps.audit, clock: deps.clock });
  const reports =
    deps.reports ??
    buildReports({
      config: deps.config,
      store: deps.store,
      clock: deps.clock,
      gate: deps.gate ?? domain.gate,
      backups,
      timeline,
      runs: agent.agentRuns,
      health: health ?? undefined,
      coverage,
      llm: qaPorts.llm,
    });
  // A scheduler built at start-up (before this app) runs `digest.weekly` through its binding.
  deps.reportBinding?.bind(reports);
  const entityNamesOf = buildEntityNames({
    inventory: domain.inventory,
    ...(catalog ? { catalog } : {}),
  });
  const qaService: Qa =
    deps.qaService ?? buildQaService(deps, qaPorts, () => services, entityNamesOf, guardChain);
  const documents = createDocumentService({
    sources: qaPorts.sources,
    deadlineMs: qaPorts.sourceDeadlineMs,
    clock: deps.clock,
    runbookMatch: deps.config.runbookMatch,
  });
  builtAuthz?.bind({
    inventory: domain.inventory,
    runtime,
    catalog: () => catalogRef,
  });
  // The household status page (spec 133): notes the operators write, and the view over the marked
  // catalog services, their health and the open incidents.
  const statusNotes = createStatusNoteService({
    store: deps.store,
    clock: deps.clock,
    ...(catalog ? { catalog } : {}),
  });
  const household = createHouseholdStatusService({
    clock: deps.clock,
    notes: statusNotes,
    incidents,
    ...(catalog ? { catalog } : {}),
    ...(health ? { health } : {}),
  });
  const evalService =
    deps.evals ??
    buildEvals({
      config: deps.config,
      store: deps.store,
      clock: deps.clock,
      qa: qaService,
      llm: qaPorts.llm,
      models: qaPorts.models,
    });
  const evalMatrix = buildEvalMatrix({
    store: deps.store,
    clock: deps.clock,
    evals: evalService,
    models: qaPorts.models,
  });
  const evalDrafts = buildEvalDrafts({
    config: deps.config,
    store: deps.store,
    clock: deps.clock,
    evals: evalService,
  });
  // The weekly retrospective (spec 177): built only when a miner is enabled.
  const retro = buildRetrospective({
    config: deps.config,
    store: deps.store,
    clock: deps.clock,
    audit: deps.audit,
    inbox,
    evalDrafts,
    llm: qaPorts.llm,
    guard: guardChain.enabled ? guardChain : null,
    ...(memory && memoryPort ? { memory: { service: memory.service, port: memoryPort } } : {}),
    lessons: {
      capture: () => {
        const c = services.qaCapture;
        if (!c) throw new Error("knowledge capture is not wired");
        return c;
      },
      available: () => services.knowledgeStore?.capabilities().write === true,
    },
    runbooks: {
      capture: () => {
        const c = services.qaCapture;
        if (!c) throw new Error("knowledge capture is not wired");
        return c;
      },
      repos: () => services.forgeChange?.repos ?? [],
      current: async (repo, path) => {
        const change = services.forgeChange;
        if (!change) return null;
        return change.port.readFile(
          { repo, ref: "main", path },
          new Date(deps.clock().getTime() + 20_000),
        );
      },
      // Operations a runbook cell may name: the default tool set minus applying a plan (ADR-0074).
      cellTool: (tool) =>
        tool !== "apply_change" && DEFAULT_AGENT_TOOL_SET.operations.includes(tool),
      cellTools: async () => {
        const rb = services.runbooks;
        if (!rb) return [];
        const out: string[][] = [];
        for (const item of (await rb.list()).runbooks) {
          const view = await rb.get(item.id);
          if (!view) continue;
          out.push(
            view.segments.flatMap((sg) =>
              sg.kind === "cell" && sg.cell.valid && sg.cell.tool ? [sg.cell.tool] : [],
            ),
          );
        }
        return out;
      },
    },
  });
  if (retro && deps.retroHolder) deps.retroHolder.current = retro.tick;
  // The sandbox reaper (spec 181 D6): start-up runs it once, then its 30 second ticker calls this.
  if (sandbox && deps.sandboxHolder) {
    deps.sandboxHolder.current = sandbox.reaper;
    const check = sandbox.port.startupCheck?.bind(sandbox.port);
    if (check) deps.sandboxHolder.startup = check;
  }
  const services: AppServices = {
    ...deps,
    realm: deps.config.realm,
    callerAuth: {
      oauth: {
        enabled: deps.config.gatewayOAuth.enabled,
        issuer: deps.config.gatewayOAuth.issuer,
        audience: deps.config.gatewayOAuth.audience,
        upstreamsClaim: deps.config.gatewayOAuth.upstreamsClaim,
      },
      delegation: { adapters: [...deps.config.delegation.adapters] },
    },
    ...(deps.config.plugins.length > 0
      ? { plugins: createPluginsService(deps.config, { clock: deps.clock }) }
      : {}),
    authz,
    sessions: createSessionManager({
      store: deps.store,
      clock: deps.clock,
      publicUrl: deps.config.publicUrl,
      ...(sessionTokenKey ? { tokenKey: sessionTokenKey } : {}),
    }),
    agentKeys,
    ...agent,
    safetyKeepRule: deps.config.safetySnapshots,
    inventory: domain.inventory,
    gate: deps.gate ?? domain.gate,
    backups,
    ...(runtime ? { runtime } : {}),
    ...(health ? { health } : {}),
    ...(storage ? { storage } : {}),
    ...(housekeeping ? { housekeeping } : {}),
    ...(expiry ? { expiry } : {}),
    ...(certRenewal ? { certRenewal } : {}),
    ...(discovery ? { discovery } : {}),
    ...(alerts ? { alerts } : {}),
    ...(detectors ? { detectors } : {}),
    ...(hygiene ? { hygiene } : {}),
    ...(hostAccess ? { hostAccess } : {}),
    ...(qaPorts.models ? { models: qaPorts.models } : {}),
    backupSkip: deps.backupSkip ?? domain.backupSkip ?? buildBackupSkip(deps),
    gateway: toolGateway,
    gatewayAdmin,
    ...(gatewayBundles ? { gatewayBundles } : {}),
    ...(logs ? { logs } : {}),
    ...(drills ? { drills } : {}),
    ...(sandbox ? { sandbox: sandbox.service } : {}),
    ...(catalog ? { catalog } : {}),
    ...(coverage ? { coverage } : {}),
    ...(drift ? { drift } : {}),
    ...(driftChecks ? { driftChecks } : {}),
    ...(reconciler ? { reconciler } : {}),
    ...(secrets ? { secrets } : {}),
    ...(credentials ? { credentials } : {}),
    ...(deploys ? { deploys } : {}),
    ...(network ? { network } : {}),
    ...(provisioning ? { provisioning } : {}),
    vmProposals: createVmProposer({
      store: deps.store,
      registry: operationRegistry,
      services: () => services,
      clock: deps.clock,
    }),
    ...(imageUpdates ? { imageUpdates } : {}),
    imageBumps: createImageBumpProposer({
      store: deps.store,
      registry: operationRegistry,
      services: () => services,
      clock: deps.clock,
    }),
    dependencies: dependencyWiring.service,
    qa: qaPorts,
    qaReview: createQaReview(deps.store),
    inbox,
    incidents,
    statusNotes,
    household,
    vmResources,
    consoleSessions,
    ...(transcodes ? { transcodes } : {}),
    ...(capture.knowledgeStore ? { knowledgeStore: capture.knowledgeStore } : {}),
    ...(capture.forgeChange ? { forgeChange: capture.forgeChange } : {}),
    ...(capture.agentPr ? { agentPr: capture.agentPr } : {}),
    qaCapture: createQaCapture({
      store: deps.store,
      registry: operationRegistry,
      services: () => services,
      llm: qaPorts.llm,
      clock: deps.clock,
      ...(guardChain.enabled ? { guard: guardChain } : {}),
    }),
    qaConfirmations:
      deps.qaConfirmations ??
      createQaConfirmations({
        store: deps.store,
        registry: operationRegistry,
        services: () => services,
        clock: deps.clock,
      }),
    documents,
    // The dependency map with documents added (spec 132, ADR-0125).
    knowledgeGraph: buildKnowledgeGraph({
      config: deps.config,
      dependencies: dependencyWiring.service,
      catalog,
      sources: qaPorts.sources,
      clock: deps.clock,
    }),
    // Executable runbooks (spec 118): runs are records; every step is an operation call.
    runbooks: createRunbookService({
      store: deps.store,
      ...(runbookHostCommand
        ? {
            hostCommands: {
              on: true,
              account: async (entity: string) => {
                await runbookHostCommand.refresh?.();
                return (
                  runbookHostCommand.targets().find((t) => t.entity === entity)?.account ?? null
                );
              },
            },
          }
        : {}),
      documents,
      registry: operationRegistry,
      services: () => services,
      clock: deps.clock,
      approvalWindowMinutes: deps.config.planTtlMinutes,
    }),
    scheduler:
      deps.scheduler ??
      buildScheduler({
        store: deps.store,
        hypervisor: deps.hypervisor,
        gate: deps.gate ?? domain.gate,
        safetyRule: deps.config.safetySnapshots,
        backups,
        probes: qaPorts.probes,
        clock: deps.clock,
        timeZone: deps.config.timeZone,
        jobServices: reports.jobServices(),
        ...(builtHygiene ? { hygieneJob: builtHygiene.job } : {}),
        ...((deps.credentialsJob ?? domain.credentials?.job)
          ? { credentialsJob: (deps.credentialsJob ?? domain.credentials?.job) as JobKind }
          : {}),
        ...((deps.expiryJob ?? domain.builtExpiry?.job)
          ? { expiryJob: (deps.expiryJob ?? domain.builtExpiry?.job) as JobKind }
          : {}),
        ...(drillJob ? { drillJob } : {}),
        ...(networkJob ? { networkJob } : {}),
        ...(driftCheckJob ? { driftCheckJob } : {}),
        ...(incidentJob ? { incidentJob } : {}),
        ...(provisioningJob ? { provisioningJob } : {}),
        ...(imageUpdatesJob ? { imageUpdatesJob } : {}),
        ...(retro ? { retroJob: retro.job } : {}),
      }),
    timeline,
    reports,
    qaService,
    ...(qaPorts.engineService ? { engines: qaPorts.engineService } : {}),
    ...(qaPorts.wikis ? { wikis: qaPorts.wikis } : {}),
    ...(qaPorts.wikiConfig ? { wikiConfig: qaPorts.wikiConfig } : {}),
    auditExport,
    // The knowledge tools search the same sources the answer path does (spec 120).
    knowledge: createKnowledgeService({
      sources: qaPorts.sources,
      deadlineMs: qaPorts.sourceDeadlineMs,
      clock: deps.clock,
      entityNames: entityNamesOf,
    }),
    evals: evalService,
    ...(evalMatrix ? { evalMatrix } : {}),
    evalDrafts,
    ...(retro ? { retro: retro.service } : {}),
    ...(memory ? { memory: memory.service } : {}),
    guardService: createGuardService({
      chain: guardChain,
      evals: createGuardEvalStore(deps.store, deps.clock),
      corpus: loadGuardCorpus,
      adapters: () =>
        configuredEvalAdapters(deps.config.guard, guardChain, {
          llm: () => guardLlm.current,
        }),
      clock: deps.clock,
    }),
  };
  // The scripted agent's tool calls run on these services (spec 053).
  agent.operations?.bind(() => services);
  // An engine's Inbox items read through the Inbox by entity (spec 082 D7).
  qaPorts.engineService?.bindEvals(services.evals);
  qaPorts.engineService?.bindInbox(async () => (await inbox.list()).groups.flatMap((g) => g.items));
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
  const ready = readiness(
    qaPorts.probes,
    deps.clock,
    httpGateway ? { toolGateway: () => httpGateway.probe() } : {},
  );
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
  // The MCP auth gateway (spec 077): a separate route, so proxied tools never mix with /mcp's own.
  // Role `app` does not serve it: the gateway is another container (spec 171 D6).
  if (role === "app") {
    app.all("/mcp/gateway/:upstream", notFound);
    app.all("/mcp/gateway/bundle/:bundle", notFound);
  } else {
    // RFC 9728 metadata for OAuth callers (spec 180 D2); none are mounted when they are off.
    mountProtectedResourceMetadata(app, deps.config);
    mountDelegationJwks(app, gateway);
    app.all(
      "/mcp/gateway/bundle/:bundle",
      createGatewayHandler(gateway, { sessionCookieName: SESSION_COOKIE }),
    );
    app.all(
      "/mcp/gateway/:upstream",
      createGatewayHandler(gateway, { sessionCookieName: SESSION_COOKIE }),
    );
    // The internal routes exist in role `all` only when the service token is set (spec 171 D7).
    if (deps.config.gateway.token) {
      app.route(
        GATEWAY_INTERNAL_PREFIX,
        gatewayInternalRoutes({ gateway, token: deps.config.gateway.token }),
      );
    }
  }

  // Everything else is the UI (assets, then React Router pages). Mounted last.
  if (deps.web !== false) mountWeb(app, { timeZone: deps.config.timeZone, ...(deps.web ?? {}) });

  return app;
};
