// The capability registry's types (ADR-0022, spec 037). An Operation is one typed capability
// over the ports: a surface (MCP today) lists it, validates input against its schema, and
// invokes it through invokeOperation, which owns the audit trail. An operation never learns
// which surface called it.
import type {
  ChartPayload,
  DiagramPayload,
  DiffPayload,
  DisplayCap,
  EntityPayload,
  ErrorCode,
  LogPayload,
  Scalar,
  ShowableKind,
  StatPayload,
  TablePayload,
} from "@infra-plane/contracts";
import type { z } from "zod";
import type { Actor, AuditVia } from "../../domain/audit.js";
import type { KeepRule } from "../../domain/safety-snapshots.js";
import type { CertRenewalPort } from "../../ports/cert-renewal.js";
import type { ForgeChangePort } from "../../ports/forge-change.js";
import type { HypervisorPort } from "../../ports/hypervisor.js";
import type { KnowledgeStorePort } from "../../ports/knowledge-store.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import type { GatewayAdminPort, ToolGatewayPort } from "../../ports/tool-gateway.js";
import type { WikiPort } from "../../ports/wiki.js";
import type { AgentKeyService } from "../agent-keys.js";
import type { AgentRunService } from "../agent-runs/runs.js";
import type { AlertService } from "../alerts/service.js";
import type { AuditExportService } from "../audit-export/service.js";
import type { AuditService } from "../audit-service.js";
import type { AuthorizationService } from "../authz/service.js";
import type { BackupSkipService } from "../backups/skip-list.js";
import type { BackupService } from "../backups.js";
import type { CatalogService } from "../catalog.js";
import type { CoverageService } from "../coverage.js";
import type { DependencyService } from "../dependencies/service.js";
import type { DeployService } from "../deploys.js";
import type { DetectorService } from "../detectors/service.js";
import type { DiscoveryService } from "../discovery/service.js";
import type { DocumentService } from "../documents.js";
import type { DriftService } from "../drift.js";
import type { DriftCheckService } from "../drift-checks/service.js";
import type { DrillService } from "../drills/service.js";
import type { ContextEngineService } from "../engines/service.js";
import type { ExpiryService } from "../expiry/service.js";
import type { Gate } from "../gate.js";
import type { TurnGuard } from "../guard/taint.js";
import type { HealthService } from "../health.js";
import type { StatusNoteService } from "../household/notes.js";
import type { HousekeepingService } from "../housekeeping/service.js";
import type { HostAccessService } from "../hygiene/host-access.js";
import type { HygieneService } from "../hygiene/service.js";
import type { ImageUpdatesService } from "../image-updates/service.js";
import type { InboxService } from "../inbox/service.js";
import type { IncidentService } from "../incidents/service.js";
import type { InventoryService } from "../inventory.js";
import type { KnowledgeService } from "../knowledge.js";
import type { KnowledgeGraphService } from "../knowledge-graph/service.js";
import type { LogService } from "../logs/service.js";
import type { MemoryService } from "../memory/service.js";
import type { ModelService } from "../models/service.js";
import type { NetworkService } from "../network/service.js";
import type { ProvisioningService } from "../provisioning/service.js";
import type { Qa } from "../qa.js";
import type { QaReview } from "../qa-review.js";
import type { RunbookService } from "../runbooks/service.js";
import type { RuntimeInventoryService } from "../runtime-inventory.js";
import type { SchedulerService } from "../scheduler/service.js";
import type { SecretsService } from "../secrets.js";
import type { StorageService } from "../storage/service.js";
import type { TimelineService } from "../timeline.js";
import type { VmResourcesService } from "../vm-resources.js";
import type { WikiConfigService } from "../wikis/service.js";

/** The services operations read, as the core's own interface (was McpServices in apps/mcp). */
export interface OperationServices {
  readonly store: RecordStorePort;
  readonly hypervisor: HypervisorPort;
  readonly audit: AuditService;
  /** The authorization service (spec 113); absent in tests that predate it: nothing is checked. */
  readonly authz?: AuthorizationService;
  readonly clock: () => Date;
  readonly agentKeys: AgentKeyService;
  readonly inventory: InventoryService;
  readonly gate: Gate;
  readonly backups: BackupService;
  readonly qaService: Qa;
  readonly qaReview: QaReview;
  /** The context engines (spec 082); present when at least one is configured. */
  readonly engines?: ContextEngineService;
  /** The workload-runtime inventory; absent when no runtime host is configured (spec 044, FR-014). */
  readonly runtime?: RuntimeInventoryService;
  /** The health service; present when a health source or a runtime host is configured (spec 045). */
  readonly health?: HealthService;
  /** The expiry service; present when an expiry source is configured (spec 065). */
  readonly expiry?: ExpiryService;
  /** The certificate renewal port; present when IP_CERT_RENEWAL is configured (spec 111). */
  readonly certRenewal?: CertRenewalPort;
  /** The discovery service; present when IP_DISCOVERY_FILE is set (spec 129). */
  readonly discovery?: DiscoveryService;
  /** The host hygiene service; present when a hygiene source is configured (spec 048). */
  readonly hygiene?: HygieneService;
  /** Host access settings (spec 064); present with host hygiene, read-only under the demo. */
  readonly hostAccess?: HostAccessService;
  /** Model providers and roles (spec 122); present when an LLM is configured. */
  readonly models?: ModelService;
  /** The backup skip list (spec 081); always present on the server. */
  readonly backupSkip?: BackupSkipService;
  /** Status notes shown on the household status page (spec 133); always present on the server. */
  readonly statusNotes?: StatusNoteService;
  /** Pass-through tools (spec 078): the MCP gateway in process, or over HTTP (spec 171 D2). */
  readonly gateway?: ToolGatewayPort;
  /** The upstream registry the operator edits (spec 077); always in process over the store. */
  readonly gatewayAdmin?: GatewayAdminPort;
  /** The restore-drill service; present when drills are configured (spec 049). */
  readonly drills?: DrillService;
  /** The deploy records; present when deploy runners are configured (spec 058). */
  readonly deploys?: DeployService;
  /** The keep rule of safety snapshots (spec 050 D5); the defaults when absent. */
  readonly safetyKeepRule?: KeepRule;
  /** The service catalog; present when one is configured (spec 046). */
  readonly catalog?: CatalogService;
  /** The log service; present when a log store is configured (spec 061). */
  readonly logs?: LogService;
  /** The coverage matrix over the catalog and the other services (spec 046). */
  readonly coverage?: CoverageService;
  /** The storage service; present when storage is configured (spec 060). */
  readonly storage?: StorageService;
  /** The host housekeeping service; present when `IP_HOUSEKEEPING` is set (spec 110). */
  readonly housekeeping?: HousekeepingService;
  /** The drift service; present when a desired-state source is configured (spec 056). */
  readonly drift?: DriftService;
  /** The scheduled drift checks; present when a desired-state source or an IaC workspace is configured (spec 073). */
  readonly driftChecks?: DriftCheckService;
  /** The secret inventory; present when a secret source is configured (spec 057). */
  readonly secrets?: SecretsService;
  /** The dependency map and blast radius; present whenever the hypervisor is (spec 055). */
  readonly dependencies?: DependencyService;
  /** The knowledge graph: the dependency map with documents added (spec 132). */
  readonly knowledgeGraph?: KnowledgeGraphService;
  /** The network service; present when proxy or DNS instances are configured (spec 074). */
  readonly network?: NetworkService;
  /** The provisioning service; present when a profile is configured (spec 076). */
  readonly provisioning?: ProvisioningService;
  /** The image-updates service; present when an image-update source is configured (spec 075). */
  readonly imageUpdates?: ImageUpdatesService;
  readonly inbox: InboxService;
  /** Incidents and postmortem drafts (spec 066). */
  readonly incidents?: IncidentService;
  readonly scheduler: SchedulerService;
  readonly timeline: TimelineService;
  /** The alert service; present when `IP_ALERTS_FILE` or the demo configures alerts (spec 059). */
  readonly alerts?: AlertService;
  /** The detector service; present when alerts are configured, even with no detectors (spec 059). */
  readonly detectors?: DetectorService;
  /** Agent runs (spec 052); the investigation operations need it. */
  readonly agentRuns?: AgentRunService;
  /** Runbook search and document reads over the document sources (spec 053 D5). */
  readonly documents?: DocumentService;
  /** Executable runbooks and their runs (spec 118). */
  readonly runbooks?: RunbookService;
  /** VM resource views (spec 062); the operations build one over the hypervisor when absent. */
  readonly vmResources?: VmResourcesService;
  /** Where lessons and decisions are written (spec 072 D3); absent: those captures are off. */
  readonly knowledgeStore?: KnowledgeStorePort;
  /** The forge write side and the repositories a runbook change may target (spec 072 D4, D6). */
  readonly forgeChange?: ForgeChangeConfig;
  /** Wikis the docs tools read, by name (spec 096, ADR-0081); absent or empty: the tools are off. */
  readonly wikis?: ReadonlyMap<string, WikiPort>;
  /** The configured wikis and their settings (spec 121); absent: wiki_list and the writes are off. */
  readonly wikiConfig?: WikiConfigService;
  /** The audit span push settings and cursor (spec 123); absent: audit_export_status and the writes are off. */
  readonly auditExport?: AuditExportService;
  /** Search and fetch over the knowledge sources (spec 120); absent or empty: the tools are off. */
  readonly knowledge?: KnowledgeService;
  /** The memory wiki (spec 179); absent while IP_MEMORY is unset: the tool and the page are off. */
  readonly memory?: MemoryService;
  /** The forge write side for agent fix pull requests; absent: the operation refuses (spec 117 D2). */
  readonly agentPr?: AgentPrConfig;
}

export interface AgentPrConfig {
  readonly port: ForgeChangePort;
  /** `owner/name` of every repository a fix pull request may target (IP_AGENT_PR_REPOS). */
  readonly repos: readonly string[];
  /** Pull requests one agent key may open per rolling 24 hours; 0 is no cap. */
  readonly dailyMax: number;
}

export interface ForgeChangeConfig {
  readonly port: ForgeChangePort;
  /** `owner/name` of every repository a runbook change may target. */
  readonly repos: readonly string[];
}

/** What an operation touches (ADR-0022 decision 5). */
export type EffectClass = "read" | "ui" | "record" | "change";

/**
 * What an operation does beyond its effect class, for the mark a surface shows (spec 053 D3).
 * ADR-0022's four effect classes stay closed; `run` rides on a `record` operation, so chat asks
 * for confirmation like a record write, and the confirmation is marked "starts a run".
 */
export type OperationMark = "run";

/** Behaviour hints a surface may translate (MCP maps them to tool annotations). */
export interface OperationHints {
  readonly readOnly?: boolean;
  readonly destructive?: boolean;
  readonly idempotent?: boolean;
  readonly openWorld?: boolean;
}

/** Which input or result fields form the audit target and plan link of a call. */
export interface OperationAudit<I, O> {
  /** Audit `target` for a call, for example { vmid }. */
  readonly target?: (input: I) => Readonly<Record<string, unknown>> | null;
  /** Audit `target` taken from the result, for ids the call creates. */
  readonly resultTarget?: (result: O) => Readonly<Record<string, unknown>> | null;
  /** Audit `planId` for a call. */
  readonly planId?: (input: I) => string | null;
  /**
   * What the audit rows keep of the input, when the input itself must not be kept (a note's body,
   * spec 179). Absent: the whole input.
   */
  readonly args?: (input: I) => unknown;
}

/** The authenticated key behind a call, when the surface has one. */
export interface OperationCaller {
  readonly keyId: string;
  readonly keyName: string;
}

/** View options of a display request: where the model may steer a block (ADR-0024). */
export interface DisplayOptions {
  /** Table only: keys of the result's rows, in order. */
  readonly columns?: readonly string[];
  /** Table only: keep rows whose fields equal these values. */
  readonly filter?: Readonly<Record<string, Scalar>>;
}

/** A display built from a stored result, before it gets its frame. */
export interface DisplayProjection {
  readonly payload:
    | TablePayload
    | EntityPayload
    | LogPayload
    | ChartPayload
    | StatPayload
    | DiffPayload
    | DiagramPayload;
  readonly cap: DisplayCap | null;
  readonly fallbackText: string;
}

/** Thrown by a projector when the view options do not fit the result. */
export class DisplayInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DisplayInputError";
  }
}

/**
 * How an operation's stored result becomes a display block (spec 039, ADR-0024). The payload is
 * built from the result only; the model supplies a handle and view options, never a value.
 */
export interface OperationDisplay<I = unknown, O = Record<string, unknown>> {
  readonly defaultKind: ShowableKind;
  /** The kind a result gets when none is asked for; absent: `defaultKind` (pass-through tools, spec 078). */
  kindFor?(result: O): ShowableKind;
  /** The kinds `project` can build; a request for another kind gets the default. */
  readonly kinds: readonly ShowableKind[];
  /**
   * Whether the kind can be built from this particular result (a chart needs two sized backups).
   * Absent means every kind in `kinds` is always buildable. `diff` is not an operation kind: it
   * is built from two results of the same operation by `show`.
   */
  supports?(kind: ShowableKind, result: O): boolean;
  /**
   * Throws DisplayInputError when `options` name a column or filter field the result lacks.
   * `kind` is the one asked for and supported; absent means the default kind.
   */
  project(result: O, options: DisplayOptions, kind?: ShowableKind): DisplayProjection;
  /** An app path to the page that shows the same data, or null; only to pages that exist. */
  openFullSize?(input: I, options: DisplayOptions): string | null;
}

/** A stored tool result a display can be built from. */
export interface DisplaySource {
  readonly handle: string;
  readonly callId: string;
  readonly operation: string;
  /** The call's arguments (already redacted). */
  readonly arguments: unknown;
  /** The redacted structured result as stored. */
  readonly result: unknown;
  readonly asOf: string;
  /** `<operation> · <target>`, the citation title; the default caption. */
  readonly title: string;
  // biome-ignore lint/suspicious/noExplicitAny: a source holds the display of any operation
  readonly display: OperationDisplay<any, any>;
}

/** A validated `show` call, to be projected once the turn's handles are final. */
export interface DisplayRequest extends DisplayOptions {
  readonly callId: string;
  readonly handle: string;
  /** Diff only: the handle of the older result. */
  readonly against?: string;
  readonly kind?: ShowableKind;
  readonly caption?: string;
}

/** The turn's display state, offered to `show` by the chat tool loop. */
export interface DisplayHost {
  /** The stored result a handle names in this conversation, or null. */
  lookup(handle: string): DisplaySource | null;
  request(req: Omit<DisplayRequest, "callId">): void;
}

/** One record a `record` operation would touch (spec 040). */
export interface RecordPreviewRow {
  readonly kind: string;
  readonly id: string;
  readonly label: string;
  /** The state the record shows as a pill. */
  readonly state?: string;
}

/** What a `record` write will do, resolved read-only before the operator confirms. */
export interface RecordPreview {
  readonly records: readonly RecordPreviewRow[];
  /** What will be written, as one sentence or question. */
  readonly summary: string;
  /** True when the write needs a reason, which the audit entry keeps. */
  readonly reasonRequired: boolean;
  /** Knowledge capture (spec 072): the exact entry the write would create. */
  readonly entry?: KnowledgePreviewEntry;
  /** Runbook change (spec 072): the file change as a `diff` display payload. */
  readonly diff?: DiffPayload;
  /** A line the confirmation shows after the summary, for example what Undo cannot do. */
  readonly note?: string;
}

/** The exact lesson or decision a capture would write, before it has an id or an author. */
export interface KnowledgePreviewEntry {
  readonly type: "lesson" | "decision";
  readonly title: string;
  readonly body: string;
  readonly tags: readonly string[];
  readonly sources: readonly { readonly ref: string; readonly title?: string | undefined }[];
  /** Decisions only. */
  readonly context?: string;
  readonly options?: readonly string[];
  readonly choice?: string;
  readonly reasons?: readonly string[];
}

/** The operation that undoes a `record` write, with its input built from the original call. */
export interface OperationInverse<I, O> {
  readonly operation: string;
  readonly input: (input: I, result: O) => unknown;
}

export interface OperationContext {
  readonly services: OperationServices;
  readonly actor: Actor;
  /** Set to `assistant` in the chat tool loop (spec 078 D4: the gateway's audit entry names it). */
  readonly via?: AuditVia;
  readonly caller?: OperationCaller;
  /** Present only in the chat tool loop. */
  readonly displays?: DisplayHost;
  /** The turn's guard (spec 173): its taint reaches plans, and a flagged relay result raises it. */
  readonly turn?: TurnGuard;
  /** The conversation and turn of a chat call (spec 179: a proposed note cites them). */
  readonly conversationId?: string;
  readonly turnId?: string;
}

/**
 * Thrown by an operation to refuse the call; the message becomes the surface's error text and
 * the audit reason, and `code` (a registry code) rides in the error's structured content.
 */
export class OperationRefusal extends Error {
  constructor(
    message: string,
    readonly code: ErrorCode,
    /** The human sentence for the structured content; defaults to the message. */
    readonly detail: string = message,
  ) {
    super(message);
    this.name = "OperationRefusal";
  }
}

/** A gate or Q&A refusal as an operation refusal: the same registry code the HTTP API reports. */
export const refusalOf = (err: {
  readonly code: ErrorCode;
  readonly message: string;
}): OperationRefusal => new OperationRefusal(`${err.code}: ${err.message}`, err.code, err.message);

/** A port feature: `feature` is a dotted path into that port's `capabilities()`. */
export interface Requirement {
  readonly port: string;
  readonly feature: string;
}

/**
 * How a read result becomes a cited chunk (spec 038 FR-005). The chunk's title is
 * `<operation id> · <target>`; its as-of time is `asOf(result)`, else the result's `confirmedAt`
 * when it has one, else the time of the call.
 */
export interface OperationEvidence<I, O> {
  /** What the call looked at, in a few words, for example `vm 100`. */
  readonly target: (input: I) => string;
  /** The result's own as-of time (ISO), or null when it has none. */
  readonly asOf?: (result: O) => string | null;
  /**
   * Set when the result is a document (spec 096 D4, ADR-0050 `documented`): the chunk is then a
   * `document` chunk with this source, item id, title and version, not a `live` one. Returns null
   * when this result is not citable (a not-found, or a navigation-only result).
   */
  readonly document?: (input: I, result: O) => DocumentEvidence | null;
}

/** What a document-citing operation says about the chunk its result becomes. */
export interface DocumentEvidence {
  /** The chunk's source name, for example `app-docs`. */
  readonly source: string;
  /** The item within the source: `<note>` or `<note>#<section>`. */
  readonly itemId: string;
  readonly title: string;
  /** The version the citation carries (the app's release version). */
  readonly version: string;
  /** When the document was written; absent: the time of the call. */
  readonly updatedAt?: string | null;
  /** Where the item lives, for the citation's reference. */
  readonly locator: string;
  /** The text the model reads and may quote; absent: the redacted JSON of the result. */
  readonly text?: string;
}

/** The as-of time of a result that carries an ISO `confirmedAt`; null when it has none. */
export const confirmedAtOf = (result: Record<string, unknown>): string | null =>
  typeof result.confirmedAt === "string" ? result.confirmedAt : null;

export interface Operation<I = unknown, O = Record<string, unknown>> {
  /** Stable id; today the MCP tool name (ADR-0022's dotted ids are a later rename). */
  readonly id: string;
  readonly title?: string;
  readonly description: string;
  readonly input: z.ZodType<I>;
  readonly output?: z.ZodType<O>;
  readonly effect: EffectClass;
  /** `record` operations that start an agent run say so (spec 053 D3); absent for the rest. */
  readonly mark?: OperationMark;
  /**
   * `record` operations only: the write is itself a proposal an operator decides later (spec 179:
   * a pending memory note), so the chat runs it at once instead of asking for a confirmation first.
   */
  readonly direct?: boolean;
  /** Port features this operation needs; all must hold for it to be offered (see resolveToolSet). */
  readonly requires?: Requirement | readonly Requirement[];
  /** How the output becomes a display block by handle (spec 039); unset: cannot be shown. */
  readonly display?: OperationDisplay<NoInfer<I>, NoInfer<O>>;
  /** How the output becomes a cited chunk in the chat tool loop (spec 038); unset: not citable. */
  readonly evidence?: OperationEvidence<I, O>;
  readonly hints?: OperationHints;
  /**
   * The input's JSON Schema when it is not the zod schema's own: a pass-through tool's, as its
   * server described it (spec 078 D7). Surfaces offer it to the model; `run` validates against it.
   */
  readonly inputJsonSchema?: Readonly<Record<string, unknown>>;
  /** Set on a pass-through tool: its server and tool name (spec 078 D1). Absent on core operations. */
  readonly ext?: { readonly server: string; readonly tool: string };
  /**
   * `record` operations only (spec 040): the records the write would touch, read-only. A chat
   * call to a `record` operation never runs; it records a pending confirmation built from this.
   */
  readonly preview?: (ctx: OperationContext, input: I) => Promise<RecordPreview>;
  /** `record` operations only: how to undo the write; absent means no Undo. */
  readonly inverse?: OperationInverse<I, O>;
  /** How long after the write Undo is offered, in ms (spec 072: 15 minutes); absent: no limit. */
  readonly undoWindowMs?: number;
  /**
   * `record` operations only: where the write's result lives (spec 072): a pull request URL or the
   * new entry's URN. The confirmation's settled line shows it. A null result shows none.
   */
  readonly settledLink?: (result: O) => { readonly href: string; readonly label: string } | null;
  readonly audit?: OperationAudit<I, O>;
  /**
   * Lists only (spec 113 D9c): drops from a result what the caller may not read. `allow` answers
   * for one entity key; null asks about an item that names no entity. An operation without it that
   * names no entity is a read of the whole estate and needs an unscoped read.
   */
  readonly scopeFilter?: (
    result: O,
    allow: (entityKey: string | null) => Promise<boolean>,
  ) => Promise<O>;
  run(ctx: OperationContext, input: I): Promise<O>;
}

// biome-ignore lint/suspicious/noExplicitAny: a registry holds operations of every input and output type
export type AnyOperation = Operation<any, any>;
