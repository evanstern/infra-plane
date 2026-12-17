// Shared Hono environment: the dependencies createApp wires, and per-request variables.
// AppServices must satisfy the narrow services interfaces of apps/api and apps/mcp (checked in
// app.ts).

import type { SessionManager, SessionRecord } from "@infra-plane/api";
import type {
  AgentKeyService,
  AgentPrConfig,
  AgentRunService,
  AgentRuntimeService,
  AlertService,
  AuditService,
  AuthorizationService,
  BackupService,
  BackupSkipService,
  CatalogService,
  ConsoleSessions,
  ContextEngineService,
  CoverageService,
  CredentialService,
  DependencyService,
  DeployRunners,
  DeployService,
  DetectorService,
  DocumentService,
  DriftCheckService,
  DriftService,
  DrillService,
  EvalDraftService,
  EvalMatrixService,
  EvalService,
  ExpiryService,
  ForgeChangeConfig,
  Gate,
  GatewayAdminPort,
  GatewayBundleAdminPort,
  GuardChain,
  GuardService,
  HealthService,
  HostAccessService,
  HouseholdStatusService,
  HousekeepingService,
  HygieneService,
  HypervisorPort,
  IdentityPort,
  ImageBumpProposer,
  ImageUpdatesService,
  InboxService,
  IncidentService,
  InventoryService,
  JobKind,
  KeepRule,
  KnowledgeGraphService,
  KnowledgeService,
  KnowledgeStorePort,
  LogService,
  MemoryPort,
  MemoryService,
  NetworkService,
  ProvisioningService,
  Qa,
  QaCapture,
  QaConfirmations,
  QaReview,
  Reconciler,
  RecordStorePort,
  ReportService,
  RetroService,
  RunbookService,
  RuntimeInventoryService,
  SchedulerService,
  SecretsService,
  StatusNoteService,
  StorageService,
  TimelineService,
  ToolGatewayPort,
  VmProposer,
  VmResourcesService,
  VmTranscodesService,
} from "@infra-plane/core";
import type { GatewayService } from "@infra-plane/gateway";
import type { FakeLogStore } from "@infra-plane/logs-fake";
import type { FakeMcpUpstream } from "@infra-plane/mcp-upstream-fake";
import type { Config } from "./config.js";
import type { DependencyWiring } from "./dependencies-wiring.js";
import type { QaPorts } from "./qa-wiring.js";
import type { ReportBinding } from "./reports-wiring.js";

/**
 * The tool gateway and the upstream registry, reached late (spec 078, 171): the gate's `ext` family
 * and the chat turns read them when they run, after `createApp` has built them.
 */
export interface GatewayHolder {
  current: ToolGatewayPort | undefined;
  admin?: GatewayAdminPort | undefined;
}

export interface AppDeps {
  readonly config: Config;
  readonly store: RecordStorePort;
  readonly identity: IdentityPort;
  readonly hypervisor: HypervisorPort;
  readonly audit: AuditService;
  /**
   * Who may do what (spec 113). Start-up builds it first so the gate can ask it; createApp builds
   * one from the configuration when omitted (tests). Anything createApp needs from it in
   * production must be passed from index.ts too.
   */
  readonly authz?: AuthorizationService;
  readonly clock: () => Date;
  /** Shared inventory poll; createApp builds one from the hypervisor when omitted. */
  readonly inventory?: InventoryService;
  /** Write gate; createApp builds one when omitted (start-up builds it to run recovery first). */
  readonly gate?: Gate;
  /**
   * Dependency map wiring (spec 055); createApp builds one when omitted. Start-up builds it first so
   * the write gate can store each plan's blast radius, and createApp binds the catalog to it.
   */
  readonly dependencyWiring?: DependencyWiring;
  /** Backup state service; createApp builds one when omitted (start-up builds it to start and stop it). */
  readonly backups?: BackupService;
  /** Workload-runtime inventory; absent when no runtime is configured (spec 044). Start-up builds and starts it. */
  readonly runtime?: RuntimeInventoryService;
  /** Agent runtimes and runs (spec 052); createApp builds them when omitted (start-up builds them to run the follower). */
  readonly agentRuntimes?: AgentRuntimeService;
  readonly agentRuns?: AgentRunService;
  /** Where the agent services get the operation services for the demo agent's tool calls. */
  readonly operations?: import("./agent-runtime-wiring.js").OperationsBinding;
  /** Health service; absent when no health source and no runtime is configured (spec 045). Start-up builds and starts it. */
  readonly health?: HealthService;
  /** Storage service; absent when no storage is configured (spec 060). Start-up builds and starts it. */
  readonly storage?: StorageService;
  /** The host housekeeping service; absent when `IP_HOUSEKEEPING` is unset (spec 110). */
  readonly housekeeping?: HousekeepingService;
  /** Expiry watch (spec 065); absent when no expiry source is configured. Start-up builds it to seed its schedule. */
  readonly expiry?: ExpiryService;
  /** The `expiry.collect` job kind (spec 065), built with the expiry service and given to the scheduler. */
  readonly expiryJob?: JobKind;
  /** Alert service; absent when alerts are not configured (spec 059). Start-up builds and starts it. */
  readonly alerts?: AlertService;
  /** Detector service, the `detectors` health source; absent with the alert service. */
  readonly detectors?: DetectorService;
  /** Host hygiene service (spec 048); createApp builds it from the configuration when omitted. */
  readonly hygiene?: HygieneService;
  /** Host access settings (spec 064); createApp takes the host ports' service when omitted. */
  readonly hostAccess?: HostAccessService;
  /** The runbook host-command port (spec 119); createApp takes the domain's when omitted. */
  readonly hostCommand?: import("@infra-plane/core").HostCommandPort | null;
  /** The certificate renewal port (spec 111); createApp takes the domain's when omitted. */
  readonly certRenewalPort?: import("@infra-plane/core").CertRenewalPort | null;
  /** The discovery wiring (spec 129); createApp takes the domain's when omitted. */
  readonly discoveryWiring?: import("./discovery-wiring.js").DiscoveryWiring | null;
  /** Network discovery and source-of-truth sync (spec 129); absent when IP_DISCOVERY[_FILE] is unset. */
  readonly discovery?: import("@infra-plane/core").DiscoveryService;
  /** The backup skip list (spec 081); createApp builds it from the configuration when omitted. */
  readonly backupSkip?: BackupSkipService;
  /** The MCP auth gateway (spec 077); createApp builds it from the configuration when omitted. */
  readonly gatewayService?: GatewayService;
  /** The guard chain (spec 173); start-up builds it once for the chat and the gateway. */
  readonly guard?: GuardChain;
  /** `fetch` for the HTTP tool gateway of role `app` (spec 171 D7); tests route it to a test gateway. */
  readonly gatewayFetch?: typeof fetch;
  /** The demo's in-process MCP upstream, built at start-up so its control port and the app share it. */
  readonly mcpUpstreamFake?: FakeMcpUpstream;
  /** Restore drills (spec 049); absent when IP_DRILL is unset. Start-up builds it for the gate; createApp builds it from the configuration when omitted. */
  readonly drills?: DrillService;
  /** The `drill.propose` job kind (spec 049); built with the drill service and given to the scheduler. */
  readonly drillJob?: JobKind;
  /** Service catalog (spec 046); createApp builds it from the configuration when omitted. */
  readonly catalog?: CatalogService;
  /** Coverage matrix over the catalog; createApp builds it when a catalog exists and this is omitted. */
  readonly coverage?: CoverageService;
  /** The log service (spec 061); createApp builds it from the configuration when omitted. */
  readonly logs?: LogService;
  /** Demo only: the fake store start-up built for its control port, so the app serves the same one. */
  readonly logsFakeStore?: FakeLogStore;
  /** Drift service (spec 056); createApp builds it from the configuration when omitted. */
  readonly drift?: DriftService;
  /** Knowledge capture ports (spec 072); createApp builds them from the configuration when omitted. */
  readonly capture?: import("./capture-wiring.js").CaptureServices;
  /** Secret inventory (spec 057); createApp builds it from the configuration when omitted. */
  readonly secrets?: SecretsService;
  /**
   * The credential broker service (spec 115). Start-up builds it so the gate, the forge ports and
   * the Settings page share one; createApp takes the domain's when omitted. Production must pass it.
   */
  readonly credentials?: CredentialService;
  /** The `credentials.revoke-retry` job kind (spec 115); present only while a broker mints. */
  readonly credentialsJob?: JobKind;
  /** Deploy records and runners (spec 058); createApp builds them from the configuration when omitted. */
  readonly deploys?: DeployService;
  /** Proxy routes and DNS records (spec 074); createApp builds them from the configuration when omitted. */
  readonly network?: NetworkService;
  /** Provision a VM through IaC (spec 076); createApp builds it from the configuration when omitted. */
  readonly provisioning?: ProvisioningService;
  /** The `vm-proposals.read` job kind (spec 076); built with the service and given to the scheduler. */
  readonly provisioningJob?: JobKind;
  /** The IaC runners provisioning and the drift checks share (spec 076). */
  readonly iacRunners?: readonly import("@infra-plane/core").IacRunnerPort[];
  /** Available image updates (spec 075); createApp builds them from the configuration when omitted. */
  readonly imageUpdates?: ImageUpdatesService;
  /** The `image-updates.read` job kind (spec 075); built with the service and given to the scheduler. */
  readonly imageUpdatesJob?: JobKind;
  /** The reference the network service resolves catalog targets through; createApp sets it when the catalog is built. */
  readonly catalogHolder?: { current: CatalogService | undefined };
  /** The gateway the gate's `ext` family calls, reached late; createApp sets it (spec 078). */
  readonly gatewayHolder?: GatewayHolder;
  /** The `network.read` job kind; present with the network service. */
  readonly networkJob?: JobKind;
  /** Scheduled drift checks (spec 073); createApp builds them from the configuration when omitted. */
  readonly driftChecks?: DriftCheckService;
  /** The opt-in reconcile setting and hook (spec 073); built with the drift checks. */
  readonly reconciler?: Reconciler;
  /** The `drift.check` job kind (spec 073); built with the drift checks and given to the scheduler. */
  readonly driftCheckJob?: JobKind;
  /** The deploy runners, for each stack's check mode in a drift check (spec 073); omitted: built with the gate. */
  readonly deployRunners?: DeployRunners;
  /** The audit span export (spec 123); createApp builds one from the configuration when omitted. */
  readonly auditExport?: import("@infra-plane/core").AuditExportService;
  /** Cited Q&A ports; createApp builds them from the configuration when omitted. */
  readonly qa?: QaPorts;
  /** The Q&A service; createApp builds one when omitted (start-up builds it to drain it on shutdown). */
  readonly qaService?: Qa;
  /** The Inbox service; createApp builds one when omitted (start-up builds it to share with the operations). */
  readonly inbox?: InboxService;
  /** Incidents and postmortem drafts (spec 066); createApp builds them when omitted. */
  readonly incidents?: IncidentService;
  /** The `incident.draft` job kind; built with the incident service and given to the scheduler. */
  readonly incidentJob?: JobKind;
  /**
   * Where createApp puts the retrospective's tick (spec 177) for start-up's ticker to call; absent
   * in tests. Left undefined while no miner is enabled.
   */
  readonly retroHolder?: { current: (() => Promise<void>) | undefined };
  /**
   * Where createApp puts the sandbox reaper (spec 181 D6) for start-up to run once and then tick;
   * left undefined while IP_SANDBOX is unset.
   */
  readonly sandboxHolder?: {
    current: import("@infra-plane/core").SandboxReaper | undefined;
    /** The adapter's start-up check (spec 186 D6); a throw refuses to start. */
    startup?: (() => Promise<void>) | undefined;
  };
  /** The built sandbox (spec 181); createApp builds it from the configuration when omitted. */
  readonly sandboxBuilt?: import("./sandbox-wiring.js").BuiltSandbox | null;
  /**
   * The memory adapter (spec 179), started by the caller (the git adapter is initialised at
   * start-up); createApp builds one from `config.memory` when omitted.
   */
  readonly memoryPort?: MemoryPort | null;
  /** Where createApp puts the memory expiry tick for start-up's ticker to call; absent in tests. */
  readonly memoryHolder?: { current: (() => Promise<void>) | undefined };
  /** The scheduler service; createApp builds one when omitted (start-up builds it to recover and tick). */
  readonly scheduler?: SchedulerService;
  /** The report service (spec 054); createApp builds one when omitted. */
  readonly reports?: ReportService;
  /** The answer-quality eval service (spec 068); createApp builds one when omitted. */
  readonly evals?: EvalService;
  /** Start-up passes the late binding of the scheduler it built; createApp binds its report service to it. */
  readonly reportBinding?: ReportBinding;
  /** Confirm, cancel and undo of record writes; createApp builds one over the operation registry when omitted (tests inject one with record operations). */
  readonly qaConfirmations?: QaConfirmations;
  /** VM resource views (spec 062); createApp builds one over the hypervisor when omitted. */
  readonly vmResources?: VmResourcesService;
  /** Transcodes of the configured media servers (spec 062); absent when none is configured. */
  readonly transcodes?: VmTranscodesService;
  /** Operator console sessions (spec 062); createApp builds the service over the hypervisor when omitted. */
  readonly consoleSessions?: ConsoleSessions;
  /** UI bridge options; omit to serve the built web app (tests may inject a handler). */
  readonly web?: import("./web.js").WebOptions | false;
}

/** Services createApp derives from AppDeps, shared by every route. */
export interface AppServices extends AppDeps {
  readonly sessions: SessionManager;
  readonly agentKeys: AgentKeyService;
  readonly inventory: InventoryService;
  readonly gate: Gate;
  /** The keep rule of safety snapshots (spec 050 D5), from the configuration. */
  readonly safetyKeepRule: KeepRule;
  readonly backups: BackupService;
  readonly agentRuntimes: AgentRuntimeService;
  readonly agentRuns: AgentRunService;
  readonly qa: QaPorts;
  /** Pass-through tools: the tool gateway, in process or over HTTP (spec 171). */
  readonly gateway?: ToolGatewayPort;
  /** The MCP upstream registry, in process over the store (spec 077). */
  readonly gatewayAdmin?: GatewayAdminPort;
  /** The bundle registry, in process over the store (spec 178). */
  readonly gatewayBundles?: GatewayBundleAdminPort;
  /** The cited Q&A operation over `qa`: owns the fetch cache and the background judge. */
  readonly qaService: Qa;
  /** Read-only review of past conversations and answers. */
  readonly qaReview: QaReview;
  /** The Inbox: ranked items from plans and backups, with snooze and dismiss. */
  readonly inbox: InboxService;
  /** Incidents and postmortem drafts (spec 066). */
  readonly incidents: IncidentService;
  /** The notes operators write on services for the household status page (spec 133). */
  readonly statusNotes: StatusNoteService;
  /** The household status page's view over the catalog, health, incidents and notes (spec 133). */
  readonly household: HouseholdStatusService;
  readonly vmResources: VmResourcesService;
  readonly consoleSessions: ConsoleSessions;
  /** Schedules and their runs (spec 047). The ticker is started by start-up, not here. */
  readonly scheduler: SchedulerService;
  /** Settles the record writes the assistant asked for (spec 040). */
  readonly qaConfirmations: QaConfirmations;
  /** The unified change timeline over the audit, backup, schedule-run and report sources. */
  readonly timeline: TimelineService;
  /** Prepares the confirm card of "Open draft PR" (spec 076); only useful with `provisioning`. */
  readonly vmProposals: VmProposer;
  /** Prepares the confirm card of "Open bump PR" (spec 075); only useful with `imageUpdates`. */
  readonly imageBumps: ImageBumpProposer;
  /** The dependency map and blast radius (spec 055); wired whenever the hypervisor is. */
  readonly dependencies?: DependencyService;
  /** Agent reports: weekly digests (spec 054). */
  readonly reports: ReportService;
  /** Answer-quality evals: golden sets and their runs (spec 068). */
  readonly evals: EvalService;
  /** Draft eval cases made from conversations (spec 176). */
  readonly evalDrafts: EvalDraftService;
  /** The weekly retrospective (spec 177); absent while no miner is enabled (IP_RETRO_MINERS). */
  readonly retro?: RetroService;
  /** The memory wiki (spec 179); absent while IP_MEMORY is unset. */
  readonly memory?: MemoryService;
  /** Model comparisons over a set (spec 176 D4); absent without a model service. */
  readonly evalMatrix?: EvalMatrixService;
  /** The guard: status for Settings and the corpus eval (spec 173 D9). */
  readonly guardService: GuardService;
  /** Runbook search and document reads over the document sources (spec 053). */
  readonly documents: DocumentService;
  /** The dependency map with documents added (spec 132). */
  readonly knowledgeGraph: KnowledgeGraphService;
  /** Executable runbooks and their runs (spec 118). */
  readonly runbooks: RunbookService;
  /** Capture from a conversation: draft, submit, open a research item (spec 072). */
  readonly qaCapture: QaCapture;
  /** Where lessons and decisions are written (spec 072); absent: those captures are off. */
  readonly knowledgeStore?: KnowledgeStorePort;
  /** The forge write side and the repositories a runbook change may target (spec 072). */
  readonly forgeChange?: ForgeChangeConfig;
  /** The agent fix pull request side and its allowed repositories (spec 117). */
  readonly agentPr?: AgentPrConfig;
  /** The effective configuration with each part's source (spec 125); no secret value. */
  readonly realm?: import("@infra-plane/contracts").RealmView;
  /** Whether OAuth callers and delegation are on (spec 180); no secret. */
  readonly callerAuth?: import("@infra-plane/contracts").GatewayCallerAuthStatus;
  /** The context engines (spec 082); absent when none is configured. */
  readonly engines?: ContextEngineService;
  /** Search and fetch over the knowledge sources (spec 120). */
  readonly knowledge?: KnowledgeService;
}

export interface AppEnv {
  Variables: {
    services: AppServices;
    /** Set by requireSession on /api and /auth/sign-out. */
    session: SessionRecord;
    /** Memoised session lookup for page requests (see web-context.ts). */
    sessionLookup: Promise<SessionRecord | null>;
  };
}
