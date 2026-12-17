// The services the HTTP API and the auth routes read, and the Hono variables they set, as this
// package's own interface (spec 027, FR-004). The composition root builds one services object
// and hands it to createApiApp and createAuthApp; this package constructs no adapter and reads no
// environment. The server's AppServices and Config satisfy these structurally.
import type {
  GatewayCallerAuthStatus,
  PluginCheck,
  PluginsView,
  RealmView,
} from "@infra-plane/contracts";
import type {
  AgentKeyService,
  AgentRunService,
  AgentRuntimeService,
  AlertService,
  AuditExportService,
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
  DeployService,
  DetectorService,
  DiscoveryService,
  DriftCheckService,
  DriftService,
  DrillService,
  EvalDraftService,
  EvalMatrixService,
  EvalService,
  ExpiryService,
  Gate,
  GatewayAdminPort,
  GatewayBundleAdminPort,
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
  KeepRule,
  KnowledgeGraphService,
  LogService,
  MemoryService,
  ModelService,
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
  SandboxService,
  SchedulerService,
  SecretsService,
  StatusNoteService,
  StorageService,
  TimelineService,
  ToolGatewayPort,
  VmProposer,
  VmResourcesService,
  VmTranscodesService,
  WikiConfigService,
} from "@infra-plane/core";
import type { SessionManager, SessionRecord } from "./auth/session.js";

/** The configuration fields the API and auth code read. */
export interface ApiConfig {
  readonly publicUrl: string;
  readonly sessionSecret: string;
}

/** The configured adapter plugins (spec 126 D8): what Settings lists and what Check runs. */
export interface PluginsService {
  view(): PluginsView;
  /** Runs `plugin.describe` on one plugin; null for a name that is not configured. Never throws. */
  check(name: string): Promise<PluginCheck | null>;
}

export interface ApiServices {
  readonly config: ApiConfig;
  readonly store: RecordStorePort;
  /** Repositories an agent fix pull request may target; absent when unconfigured (spec 117). */
  readonly agentPr?: { readonly repos: readonly string[] };
  readonly identity: IdentityPort;
  readonly hypervisor: HypervisorPort;
  readonly audit: AuditService;
  /** Who may do what (spec 113); absent in tests that predate it: nothing is checked. */
  readonly authz?: AuthorizationService;
  readonly clock: () => Date;
  readonly sessions: SessionManager;
  readonly agentKeys: AgentKeyService;
  readonly inventory: InventoryService;
  readonly gate: Gate;
  readonly backups: BackupService;
  readonly qaService: Qa;
  readonly qaReview: QaReview;
  /** The workload-runtime inventory; absent when no runtime host is configured (spec 044). */
  readonly runtime?: RuntimeInventoryService;
  /** The health service; absent when no health source and no runtime is configured (spec 045). */
  readonly health?: HealthService;
  /** The log service; absent when no log store is configured (spec 061). */
  readonly logs?: LogService;
  /** The storage service; absent when no storage is configured (spec 060). */
  readonly storage?: StorageService;
  /** The host housekeeping service; absent when `IP_HOUSEKEEPING` is unset (spec 110). */
  readonly housekeeping?: HousekeepingService;
  /** The context engines (spec 082); absent when none is configured: the list is empty. */
  readonly engines?: ContextEngineService;
  /** The alert service; absent when alerts are not configured: every alert route is 404 (spec 059). */
  readonly alerts?: AlertService;
  /** The detector service; present with the alert service. */
  readonly detectors?: DetectorService;
  /** The expiry service (spec 065); absent when no expiry source is configured. */
  readonly expiry?: ExpiryService;
  /** Network discovery and source-of-truth sync (spec 129); absent when none is configured. */
  readonly discovery?: DiscoveryService;
  /** The host hygiene service; absent when no hygiene source is configured (spec 048). */
  readonly hygiene?: HygieneService;
  /** The effective configuration with each part's source (spec 125); absent in tests that skip it. */
  readonly realm?: RealmView;
  /** Whether OAuth callers and delegation are on (spec 180); absent reads as all off. */
  readonly callerAuth?: GatewayCallerAuthStatus;
  /** The configured out-of-process adapter plugins (spec 126); absent when none is configured. */
  readonly plugins?: PluginsService;
  /** Host access settings (spec 064); absent when hygiene is not configured. */
  readonly hostAccess?: HostAccessService;
  /** The audit span export settings and push state (spec 123); the server always builds it. */
  readonly auditExport?: AuditExportService;
  /** Model providers and roles (spec 122); absent when no model is configured. */
  readonly models?: ModelService;
  /** Wiki settings (spec 121); the server always builds it. */
  readonly wikiConfig?: WikiConfigService;
  /** The backup skip list (spec 081); the server always builds it. */
  readonly backupSkip?: BackupSkipService;
  /** Pass-through tools (spec 078): the tool gateway, in process or over HTTP (spec 171). */
  readonly gateway?: ToolGatewayPort;
  /** The MCP upstream registry (spec 077); its settings are served at /api/mcp-upstreams. */
  readonly gatewayAdmin?: GatewayAdminPort;
  /** The bundle registry (spec 178), served at /api/mcp-bundles. */
  readonly gatewayBundles?: GatewayBundleAdminPort;
  /** The sandbox service (spec 181); absent when IP_SANDBOX is unset. */
  readonly sandbox?: SandboxService;
  /** The restore-drill service; absent when drills are not configured (spec 049). */
  readonly drills?: DrillService;
  /** The keep rule of safety snapshots (spec 050 D5); the defaults when absent. */
  readonly safetyKeepRule?: KeepRule;
  /** The service catalog; absent when none is configured (spec 046). */
  readonly catalog?: CatalogService;
  /** The household status page's view (spec 133); the server always builds it. */
  readonly household?: HouseholdStatusService;
  /** The status notes operators write on services (spec 133); the server always builds it. */
  readonly statusNotes?: StatusNoteService;
  /** The coverage matrix; absent when no catalog is configured (spec 046). */
  readonly coverage?: CoverageService;
  /** The drift service; absent when no desired-state source is configured (spec 056). */
  readonly drift?: DriftService;
  /** Scheduled drift checks; absent when no desired-state source and no IaC workspace is configured (spec 073). */
  readonly driftChecks?: DriftCheckService;
  /** The per-stack reconcile setting; present with the drift checks (spec 073). */
  readonly reconciler?: Reconciler;
  /** The secret inventory; absent when no secret source is configured (spec 057). */
  readonly secrets?: SecretsService;
  /** The credential broker: adapters and recent credential ids (spec 115). Names and ids only. */
  readonly credentials?: CredentialService;
  /** Deploy records and the runner per stack; absent when no deploy runner is configured (spec 058). */
  readonly deploys?: DeployService;
  /** Proxy routes and DNS records; absent when no instance is configured (spec 074). */
  readonly network?: NetworkService;
  /** Provision a VM through IaC; absent when no profile is configured (spec 076). */
  readonly provisioning?: ProvisioningService;
  /** Prepares the confirm card of "Open draft PR" (spec 076). */
  readonly vmProposals: VmProposer;
  /** Available image updates; absent when no image-update source is configured (spec 075). */
  readonly imageUpdates?: ImageUpdatesService;
  /** Prepares the confirm card of "Open bump PR" (spec 075). */
  readonly imageBumps: ImageBumpProposer;
  /** The dependency map and blast radius; present whenever the hypervisor is (spec 055). */
  readonly dependencies?: DependencyService;
  /** The knowledge graph: the dependency map with documents added (spec 132). */
  readonly knowledgeGraph?: KnowledgeGraphService;
  readonly inbox: InboxService;
  /** Incidents and postmortem drafts (spec 066). */
  readonly incidents: IncidentService;
  /** VM allocation, metric series and right-sizing hints (spec 062). */
  readonly vmResources: VmResourcesService;
  /** Operator console sessions (spec 062). */
  readonly consoleSessions: ConsoleSessions;
  /** Transcodes of the media servers placed on a VM; absent when none is configured (spec 062). */
  readonly transcodes?: VmTranscodesService;
  readonly scheduler: SchedulerService;
  /** Executable runbooks and their runs (spec 118). */
  readonly runbooks: RunbookService;
  /** Configured agent runtimes and the runs started on them (spec 052). */
  readonly agentRuntimes: AgentRuntimeService;
  readonly agentRuns: AgentRunService;
  /** Confirm, cancel and undo of a record write the assistant asked for (spec 040). */
  readonly qaConfirmations: QaConfirmations;
  /** Capture from a conversation: draft, submit, open a research item (spec 072). */
  readonly qaCapture: QaCapture;
  readonly timeline: TimelineService;
  /** Agent reports: weekly digests (spec 054). */
  readonly reports: ReportService;
  /** Answer-quality evals: golden sets and their runs (spec 068). */
  readonly evals: EvalService;
  /** Draft eval cases made from conversations (spec 176). */
  readonly evalDrafts: EvalDraftService;
  /** Model comparisons over a set (spec 176 D4); absent without a model service. */
  readonly evalMatrix?: EvalMatrixService;
  /** The weekly retrospective (spec 177); absent while no miner is enabled. */
  readonly retro?: RetroService;
  /** The memory wiki (spec 179); absent while IP_MEMORY is unset. */
  readonly memory?: MemoryService;
  /** The guard: status for Settings and the corpus eval (spec 173 D9). */
  readonly guardService: GuardService;
}

export interface ApiEnv {
  Variables: {
    services: ApiServices;
    /** Set by requireSession on /api and /auth/sign-out. */
    session: SessionRecord;
    /** Memoised session lookup for page requests (see lookupSession). */
    sessionLookup: Promise<SessionRecord | null>;
  };
}
