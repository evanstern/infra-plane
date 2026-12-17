// Browser-side client for the agent-key endpoints. Response shapes follow the server contract.
import {
  type ActorView,
  type AddAgentRuntimeRequest,
  type AgentKeyView,
  type AgentReportList,
  type AgentReportView,
  type AgentRuntimeCheck,
  type AgentRuntimeList,
  type AgentRuntimeView,
  type AlertGroupView,
  type ApprovalVia,
  type ApprovalView,
  type AuditEntryView,
  type AuditExportFields,
  type AuditExportQuery,
  type AuditExportResetResult,
  type AuditExportView,
  type AuditPage,
  type AuthzBindingInput,
  type AuthzBindingView,
  type AuthzMe,
  type AuthzOverview,
  type AuthzTierView,
  agentKeyListSchema,
  agentReportListSchema,
  agentReportSchema,
  agentRuntimeCheckSchema,
  agentRuntimeListSchema,
  alertGroupViewSchema,
  auditExportResetResultSchema,
  auditExportViewSchema,
  auditPageSchema,
  authzBindingSchema,
  authzMeSchema,
  authzOverviewSchema,
  type BackupCapabilitiesView,
  type BackupSkipFields,
  type BackupSkipList,
  type BackupSkipWriteResult,
  type BackupStateView,
  type BlastRadiusView,
  backupCapabilitiesSchema,
  backupSkipListSchema,
  backupSkipWriteResultSchema,
  backupStateSchema,
  blastRadiusSchema,
  type CaptureDraft,
  type CaptureDraftRequest,
  type CaptureOptions,
  type CaptureSubmitResponse,
  type CatalogEntryView,
  type CatalogList,
  type CatalogPutRequest,
  type CheckAccessRequest,
  type CheckAccessResult,
  type ConfirmationView,
  type Coverage,
  type CreatedAgentKey,
  type CreatedAgentRuntime,
  type CreateEvalDraftRequest,
  type CredentialsView,
  captureDraftSchema,
  captureOptionsSchema,
  captureSubmitResponseSchema,
  catalogEntrySchema,
  catalogListSchema,
  checkAccessResultSchema,
  confirmationViewSchema,
  coverageSchema,
  createdAgentKeySchema,
  createdAgentRuntimeSchema,
  credentialsViewSchema,
  type DependenciesResponse,
  type DependencyGraphView,
  type DeploysResponse,
  type DeviceListView,
  type DeviceView,
  type DiscoveryStatusView,
  type DriftChecksResponse,
  type DriftCheckView,
  type DriftReport,
  type DrillsResponse,
  declaredShareRemovedSchema,
  dependenciesResponseSchema,
  dependencyGraphSchema,
  deploysResponseSchema,
  deviceListViewSchema,
  deviceViewSchema,
  discoveryStatusViewSchema,
  driftCheckSchema,
  driftChecksResponseSchema,
  driftReportSchema,
  drillsResponseSchema,
  type EngineDetail,
  type EngineFetchResult,
  type EngineHealth,
  type EngineList,
  type EngineRetrieval,
  type EngineSearchResult,
  type EngineSummary,
  type EntityHealthView,
  type ErrorCode,
  type EvalDraftAddResult,
  type EvalDraftView,
  type EvalMatrixList,
  type EvalMatrixView,
  type EvalRunList,
  type EvalRunView,
  type EvalSetList,
  type ExpiryReportView,
  type ExpiryWindowsPatch,
  type ExpiryWindowsView,
  engineDetailSchema,
  engineFetchResultSchema,
  engineHealthSchema,
  engineListSchema,
  engineRetrievalSchema,
  engineSearchResultSchema,
  entityHealthSchema,
  errorEnvelopeSchema,
  evalDraftAddResultSchema,
  evalDraftViewSchema,
  evalMatrixListSchema,
  evalMatrixViewSchema,
  evalRunListSchema,
  evalRunViewSchema,
  evalSetListSchema,
  expiryReportViewSchema,
  expiryWindowsViewSchema,
  type FactDisagreement,
  type ForecastDetail,
  factDisagreementSchema,
  forecastDetailSchema,
  type GatewayCallerAuthStatus,
  gatewayCallerAuthStatusSchema,
  type HealthReportView,
  type HostAccessFields,
  type HostAccessList,
  type HostAccessResetResult,
  type HostAccessTestResult,
  type HostAccessView,
  type HouseholdStatusView,
  type HvTemplatesResponse,
  type HygieneEntityView,
  type HygieneReportView,
  healthReportSchema,
  hostAccessListSchema,
  hostAccessResetResultSchema,
  hostAccessTestResultSchema,
  hostAccessViewSchema,
  householdStatusSchema,
  hvTemplatesResponseSchema,
  hygieneEntityViewSchema,
  hygieneReportSchema,
  type ImageSourceState,
  type ImageUpdatesResponse,
  type ImageUpdateView,
  type InboxItemResponseView,
  type InboxItemView,
  type InboxListView,
  type InboxQuietView,
  type IncidentAcknowledgeRequest,
  type IncidentDeclareRequest,
  type IncidentView,
  type InstanceShares,
  type Inventory,
  type InventoryNode,
  type InventoryVm,
  imageUpdatesResponseSchema,
  imageUpdateViewSchema,
  inboxItemResponseSchema,
  inboxListSchema,
  inboxQuietSchema,
  incidentViewSchema,
  instanceSharesSchema,
  inventorySchema,
  type KnowledgeGraphView,
  knowledgeGraphViewSchema,
  type LogCountInput,
  type LogCounts,
  type LogDraftInput,
  type LogNativeInput,
  type LogPage,
  type LogQueryInput,
  type LogQueryPage,
  type LogStoreView,
  logCountsSchema,
  logPageSchema,
  logQueryPageSchema,
  logStoreViewSchema,
  type McpBundleFields,
  type McpBundleList,
  type McpBundleResetResult,
  type McpBundleView,
  type McpUpstreamCheckResult,
  type McpUpstreamFields,
  type McpUpstreamList,
  type McpUpstreamResetResult,
  type McpUpstreamView,
  type MemoryChange,
  type MemoryCreated,
  type MemoryListResponse,
  type MemoryNote,
  type MemoryState,
  type MemoryStatus,
  type MountProbeStatusView,
  mcpBundleListSchema,
  mcpBundleResetResultSchema,
  mcpBundleViewSchema,
  mcpUpstreamCheckResultSchema,
  mcpUpstreamListSchema,
  mcpUpstreamResetResultSchema,
  mcpUpstreamViewSchema,
  memoryChangeSchema,
  memoryCreatedSchema,
  memoryListResponseSchema,
  memoryNoteSchema,
  memoryStatusSchema,
  mountProbeStatusSchema,
  type NetworkSource,
  type NewSinceQuery,
  type NodeHousekeepingView,
  type NotificationSettingsView,
  nodeHousekeepingSchema,
  notificationSettingsViewSchema,
  type PatternReport,
  type PlanAction,
  type PlanDetailView,
  type PlanOutcome,
  type PlanPage,
  type PlanStatus,
  type PlanStepView,
  type PlanView,
  type PluginCheck,
  type PluginsView,
  type PostmortemEditRequest,
  type PostmortemView,
  type ProvisioningProfilesResponse,
  type ProvisioningProfileView,
  patternReportSchema,
  planDetailSchema,
  planOutputViewSchema,
  planPageSchema,
  planSchema,
  pluginCheckSchema,
  pluginsViewSchema,
  postmortemViewSchema,
  provisioningProfilesResponseSchema,
  type QueryDraft,
  queryDraftSchema,
  type RealmView,
  type ReconcileView,
  type RecordProofRequest,
  type RecordsResponse,
  type RescanResult,
  type ResearchOpened,
  type RestoreProofView,
  type RetroDecisionView,
  type RetroListView,
  type RetroRunNowView,
  type RetroRunView,
  type RoutesResponse,
  type RunList,
  type RunPullRequestView,
  type RuntimeHostState,
  type RunView,
  realmViewSchema,
  reconcileViewSchema,
  recordsResponseSchema,
  rescanResultSchema,
  researchOpenedSchema,
  restoreProofSchema,
  retroDecisionSchema,
  retroListSchema,
  retroRunNowSchema,
  retroRunSchema,
  revokedAgentKeySchema,
  revokedAgentRuntimeSchema,
  routesResponseSchema,
  runListSchema,
  runPullRequestListSchema,
  runSchema,
  runtimeHostListSchema,
  type SandboxesResponse,
  type SandboxView,
  type ScheduleCreateRequest,
  type ScheduleJobKindView,
  type ScheduleListView,
  type ScheduleRunsPage,
  type ScheduleRunView,
  type ScheduleUpdateRequest,
  type ScheduleView,
  type SchemaOf,
  type SecretInventory,
  type ShareDetail,
  type ShareEntry,
  type ShareView,
  type SnapshotListView,
  type SnapshotView,
  type StackDetail,
  type StackDrift,
  type StartEvalMatrixRequest,
  type StartInvestigationRequest,
  type StartRunRequest,
  type StatusNoteInput,
  type StatusNoteResponse,
  type StatusNoteView,
  type StorageInstanceView,
  type StorageReport,
  type SubjectDetailView,
  sandboxesResponseSchema,
  sandboxViewSchema,
  scheduleDeleteResponseSchema,
  scheduleListSchema,
  scheduleRunSchema,
  scheduleRunsPageSchema,
  scheduleSchema,
  secretInventorySchema,
  shareDetailSchema,
  shareEntrySchema,
  shareViewSchema,
  snapshotListSchema,
  stackDetailSchema,
  stackDriftSchema,
  statusNoteClearedSchema,
  statusNoteResponseSchema,
  statusNoteSchema,
  storageInstanceViewSchema,
  storageReportSchema,
  subjectDetailSchema,
  type TestSendResult,
  type TimelinePage,
  testSendResultSchema,
  timelinePageSchema,
  type VerifyResult,
  type VmPreview,
  type VmProposalsResponse,
  type VmProposalView,
  verifyResultSchema,
  vmPreviewSchema,
  vmProposalSchema,
  vmProposalsResponseSchema,
  type WikiFields,
  type WikiList,
  type WikiRemoveResult,
  type WikiView,
  wikiListSchema,
  wikiRemoveResultSchema,
  wikiViewSchema,
} from "@infra-plane/contracts";

// The wire shapes are declared once, in `@infra-plane/contracts` (ADR-0021). The names the screens
// import are aliases of the inferred types.
export type AgentKey = AgentKeyView;
export type {
  CreatedAgentKey,
  Inventory,
  InventoryNode,
  InventoryVm,
  PlanAction,
  PlanOutcome,
  PlanStatus,
  VerifyResult,
};
export type Actor = ActorView;
export type PlanStep = PlanStepView;
export type Plan = PlanView;
export type Approval = ApprovalView;
export type AuditEntry = AuditEntryView;
export type PlanDetail = PlanDetailView;
export type Snapshot = SnapshotView;
export type SnapshotList = SnapshotListView;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: ErrorCode | null,
    /** The envelope's `details`, when it had any (a catalog conflict carries the stored entry). */
    readonly details?: unknown,
    /** The envelope's own message, without the "Request failed" prefix; null when it had none. */
    readonly detail: string | null = null,
  ) {
    super(message);
  }
}

/** A refused call as the reason a person reads: the envelope's own message, else the error's. */
export function gateRefusalText(e: unknown): string {
  if (e instanceof ApiError) return e.detail ?? e.message;
  return e instanceof Error ? e.message : "Unexpected error";
}

/**
 * Reads the error envelope from a non-2xx response. A body that is not an envelope (not JSON, or
 * another shape) gives a null code and a null message; the status line is then all there is.
 */
export async function readErrorEnvelope(
  response: Response,
): Promise<{ code: ErrorCode | null; message: string | null; details?: unknown }> {
  try {
    const parsed = errorEnvelopeSchema.safeParse(await response.json());
    if (parsed.success) {
      const { code, message, details } = parsed.data.error;
      return { code, message, ...(details !== undefined ? { details } : {}) };
    }
  } catch {
    // Body was not JSON; the status line is enough.
  }
  return { code: null, message: null };
}

/**
 * Fetches `path` and parses the success body with `schema`. A non-2xx response throws an ApiError
 * carrying the envelope's code. A success body that fails its schema throws an ApiError with code
 * `internal`: the server and this client disagree about the shape.
 */
export async function request<T>(
  path: string,
  csrf: string | null,
  schema: SchemaOf<T>,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("accept", "application/json");
  if (init.method && init.method !== "GET") {
    headers.set("x-csrf-token", csrf ?? "");
  }
  const response = await fetch(path, { ...init, headers, credentials: "same-origin" });
  if (!response.ok) {
    const { code, message, details } = await readErrorEnvelope(response);
    const detail = message === null ? "" : `: ${message}`;
    throw new ApiError(
      `Request failed (${response.status})${detail}`,
      response.status,
      code,
      details,
      message,
    );
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ApiError("The response was not valid JSON", response.status, "internal");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new ApiError("The response did not match its contract", response.status, "internal");
  }
  return parsed.data;
}

/** What a route loader returns when the API says no one is signed in (HTTP 401). */
export const SIGNED_OUT = { signedOut: true } as const;
export type SignedOut = typeof SIGNED_OUT;

export function isSignedOut(value: unknown): value is SignedOut {
  return value === SIGNED_OUT;
}

/** Runs a route loader's API calls. A 401 becomes SIGNED_OUT; every other error is rethrown. */
export async function loadSignedIn<T>(load: () => Promise<T>): Promise<T | SignedOut> {
  try {
    return await load();
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return SIGNED_OUT;
    throw e;
  }
}

export async function listAgentKeys(): Promise<AgentKey[]> {
  const body = await request("/api/agent-keys", null, agentKeyListSchema);
  return body.keys;
}

/** `upstreams`: gateway upstream names or `*` the key may reach (spec 077); none by default. */
export function createAgentKey(
  name: string,
  csrf: string | null,
  upstreams: readonly string[] = [],
  extTools: readonly string[] = [],
  prRepos: readonly string[] = [],
  tier?: AuthzTierView,
): Promise<CreatedAgentKey> {
  return request("/api/agent-keys", csrf, createdAgentKeySchema, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name,
      ...(upstreams.length > 0 ? { upstreams } : {}),
      ...(extTools.length > 0 ? { extTools } : {}),
      ...(prRepos.length > 0 ? { prRepos } : {}),
      ...(tier !== undefined ? { tier } : {}),
    }),
  });
}

export async function revokeAgentKey(id: string, csrf: string | null): Promise<void> {
  await request(`/api/agent-keys/${encodeURIComponent(id)}/revoke`, csrf, revokedAgentKeySchema, {
    method: "POST",
  });
}

export function getInventory(): Promise<Inventory> {
  return request("/api/inventory", null, inventorySchema);
}

// ---- Backups (spec 030) ----

export type BackupState = BackupStateView;
export type SubjectDetail = SubjectDetailView;
export type BackupCapabilities = BackupCapabilitiesView;
export type RestoreProof = RestoreProofView;
export type { RecordProofRequest };

export function getBackups(): Promise<BackupState> {
  return request("/api/backups", null, backupStateSchema);
}

export function getBackupSubject(key: string): Promise<SubjectDetail> {
  return request(`/api/backups/subjects/${encodeURIComponent(key)}`, null, subjectDetailSchema);
}

export function getBackupCapabilities(): Promise<BackupCapabilities> {
  return request("/api/backups/capabilities", null, backupCapabilitiesSchema);
}

export function recordRestoreProof(
  key: string,
  input: RecordProofRequest,
  csrf: string | null,
): Promise<RestoreProof> {
  return request(
    `/api/backups/subjects/${encodeURIComponent(key)}/proofs`,
    csrf,
    restoreProofSchema,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    },
  );
}

/**
 * "Back up now": a `vm.backup` plan with the server's default storage and snapshot mode. It names
 * a compression mode only when given one; otherwise the server's default (zstd) applies.
 */
export function createBackupPlan(
  vmid: number,
  csrf: string | null,
  compress?: "zstd" | "gzip" | "lzo" | "none",
): Promise<Plan> {
  return createPlan(
    "vm.backup",
    vmid,
    { mode: "snapshot", ...(compress ? { compress } : {}) },
    csrf,
  );
}

// ---- Inbox (spec 034) ----

export type InboxList = InboxListView;
export type InboxItem = InboxItemView;
export type InboxItemResponse = InboxItemResponseView;
export type InboxQuiet = InboxQuietView;

/** Item ids carry colons and may carry slashes: always encode them into one path segment. */
const inboxItemPath = (id: string): string => `/api/inbox/${encodeURIComponent(id)}`;

/**
 * The Inbox list; with `entity` (`<kind>:<id>`, for example `vm:9001`) only that entity's open
 * items (spec 142, "Needs you").
 */
export function getInbox(entity?: string): Promise<InboxList> {
  const query = entity ? `?entity=${encodeURIComponent(entity)}` : "";
  return request(`/api/inbox${query}`, null, inboxListSchema);
}

export function getInboxQuiet(): Promise<InboxQuiet> {
  return request("/api/inbox/quiet", null, inboxQuietSchema);
}

export function getInboxItem(id: string): Promise<InboxItemResponse> {
  return request(inboxItemPath(id), null, inboxItemResponseSchema);
}

const jsonPost = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export function snoozeInboxItem(
  id: string,
  input: { reason: string; until: string },
  csrf: string | null,
): Promise<InboxItemResponse> {
  return request(`${inboxItemPath(id)}/snooze`, csrf, inboxItemResponseSchema, jsonPost(input));
}

export function dismissInboxItem(
  id: string,
  input: { reason: string },
  csrf: string | null,
): Promise<InboxItemResponse> {
  return request(`${inboxItemPath(id)}/dismiss`, csrf, inboxItemResponseSchema, jsonPost(input));
}

export function undoInboxItem(id: string, csrf: string | null): Promise<InboxItemResponse> {
  return request(`${inboxItemPath(id)}/undo`, csrf, inboxItemResponseSchema, jsonPost({}));
}

/** Fired on `window` after a snooze, dismiss or undo, so the top bar count reloads. */
export const INBOX_CHANGED_EVENT = "infra-plane:inbox-changed";

// ---- Schedules (spec 047) ----

export type Schedule = ScheduleView;
export type ScheduleRun = ScheduleRunView;
export type ScheduleList = ScheduleListView;
export type ScheduleJobKind = ScheduleJobKindView;
export type { ScheduleCreateRequest, ScheduleRunsPage, ScheduleUpdateRequest };

const schedulePath = (id: string): string => `/api/schedules/${encodeURIComponent(id)}`;

export function getSchedules(): Promise<ScheduleList> {
  return request("/api/schedules", null, scheduleListSchema);
}

/** Newest first. */
export function getScheduleRuns(id: string, limit = 10): Promise<ScheduleRunsPage> {
  return request(`${schedulePath(id)}/runs?limit=${limit}`, null, scheduleRunsPageSchema);
}

export function createSchedule(body: ScheduleCreateRequest, csrf: string | null) {
  return request("/api/schedules", csrf, scheduleSchema, jsonPost(body));
}

export function updateSchedule(id: string, body: ScheduleUpdateRequest, csrf: string | null) {
  return request(schedulePath(id), csrf, scheduleSchema, { ...jsonPost(body), method: "PATCH" });
}

export function pauseSchedule(id: string, csrf: string | null) {
  return request(`${schedulePath(id)}/pause`, csrf, scheduleSchema, { method: "POST" });
}

export function resumeSchedule(id: string, csrf: string | null) {
  return request(`${schedulePath(id)}/resume`, csrf, scheduleSchema, { method: "POST" });
}

/** Starts a run and returns it (state running, or skipped); the job ends in the background. */
export function runScheduleNow(id: string, csrf: string | null): Promise<ScheduleRun> {
  return request(`${schedulePath(id)}/run`, csrf, scheduleRunSchema, { method: "POST" });
}

export async function deleteSchedule(id: string, csrf: string | null): Promise<void> {
  await request(schedulePath(id), csrf, scheduleDeleteResponseSchema, { method: "DELETE" });
}

// ---- Plans, snapshots, audit ----

export function actorLabel(actor: Actor | null | undefined): string {
  if (!actor) return "unknown";
  if (actor.kind === "agent") return `agent ${actor.keyId ?? ""}`.trim();
  return `${actor.kind} ${"subject" in actor ? actor.subject : ""}`.trim();
}

/** Statuses in the order the filter lists them (a display order, not a wire shape). */
export const PLAN_STATUSES: readonly PlanStatus[] = [
  "pending",
  "approved",
  "applying",
  "applied",
  "rejected",
  "expired",
  "invalid",
];

export function createPlan(
  action: PlanAction,
  vmid: number,
  params: Record<string, unknown>,
  csrf: string | null,
): Promise<Plan> {
  return request("/api/plans", csrf, planSchema, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, vmid, params }),
  });
}

export function getPlan(id: string): Promise<PlanDetail> {
  return request(`/api/plans/${encodeURIComponent(id)}`, null, planDetailSchema);
}

/** What a host.command plan's command wrote, for the operator's plan page; `run` is null until it ran. */
export function getPlanOutput(id: string) {
  return request(`/api/plans/${encodeURIComponent(id)}/output`, null, planOutputViewSchema);
}

export function decidePlan(
  id: string,
  decision: "approve" | "reject",
  planVersion: number,
  csrf: string | null,
  /** Where the operator decided; the plan page sends nothing, the chat block sends "chat". */
  via?: ApprovalVia,
  /** The plan warnings the operator accepted (spec 081 D10); only the plan page sends them. */
  overrideWarnings?: string[],
  /** Spec 173 D8: the plan page says the operator saw the guard's reasons for a tainted plan. */
  reviewedTaint?: boolean,
): Promise<Plan> {
  return request(`/api/plans/${encodeURIComponent(id)}/${decision}`, csrf, planSchema, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      planVersion,
      ...(via ? { via } : {}),
      ...(overrideWarnings && overrideWarnings.length > 0 ? { overrideWarnings } : {}),
      ...(reviewedTaint && decision === "approve" ? { reviewedTaint } : {}),
    }),
  });
}

/** Settles a record write the assistant asked for (spec 040): confirm with a reason, cancel, or undo. */
export function settleConfirmation(
  answerId: string,
  confirmationId: string,
  action: "confirm" | "cancel" | "undo",
  csrf: string | null,
  reason?: string,
): Promise<ConfirmationView> {
  const path = `/api/qa/answers/${encodeURIComponent(answerId)}/confirmations/${encodeURIComponent(confirmationId)}/${action}`;
  return request(path, csrf, confirmationViewSchema, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(action === "confirm" && reason ? { reason } : {}),
  });
}

/** The capture kinds this deployment offers, and the repositories a runbook change may target (spec 072). */
export function getCaptureOptions(): Promise<CaptureOptions> {
  return request("/api/qa/capture", null, captureOptionsSchema);
}

/** The assistant's draft of a capture from a conversation, for the operator to edit. */
export function draftCapture(
  conversationId: string,
  body: CaptureDraftRequest,
  csrf: string | null,
): Promise<CaptureDraft> {
  return request(
    `/api/qa/conversations/${encodeURIComponent(conversationId)}/capture/draft`,
    csrf,
    captureDraftSchema,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
}

/** Puts the edited draft on the conversation as one confirmation to settle. */
export function submitCapture(
  conversationId: string,
  body: { answerId?: string; draft: CaptureDraft },
  csrf: string | null,
): Promise<CaptureSubmitResponse> {
  return request(
    `/api/qa/conversations/${encodeURIComponent(conversationId)}/capture`,
    csrf,
    captureSubmitResponseSchema,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
}

/** Opens a research item in the inbox for an abstained answer (spec 072 D5). */
export function openResearchItem(answerId: string, csrf: string | null): Promise<ResearchOpened> {
  return request(
    `/api/qa/answers/${encodeURIComponent(answerId)}/research`,
    csrf,
    researchOpenedSchema,
    { method: "POST", headers: { "content-type": "application/json" }, body: "{}" },
  );
}

export function applyPlan(id: string, csrf: string | null): Promise<Plan> {
  return request(`/api/plans/${encodeURIComponent(id)}/apply`, csrf, planSchema, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({}),
  });
}

export function listPlans(filter: {
  status?: string;
  vmid?: string;
  cursor?: string | null;
}): Promise<PlanPage> {
  const q = new URLSearchParams();
  if (filter.status) q.set("status", filter.status);
  if (filter.vmid) q.set("vmid", filter.vmid);
  if (filter.cursor) q.set("cursor", filter.cursor);
  return request(`/api/plans?${q.toString()}`, null, planPageSchema);
}

export function getSnapshots(vmid: number | string): Promise<SnapshotList> {
  return request(
    `/api/vms/${encodeURIComponent(String(vmid))}/snapshots`,
    null,
    snapshotListSchema,
  );
}

export interface AuditFilter {
  from?: string;
  to?: string;
  actor?: string;
  vmid?: string;
  outcome?: string;
  /** `gateway` shows the MCP gateway's entries only (spec 077). */
  surface?: string;
  /** `change` or `read` (spec 101); entries written before it existed match neither. */
  kind?: string;
  cursor?: string | null;
}

export function listAudit(filter: AuditFilter): Promise<AuditPage> {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(filter)) if (v) q.set(k, v);
  return request(`/api/audit?${q.toString()}`, null, auditPageSchema);
}

export function verifyAudit(csrf: string | null): Promise<VerifyResult> {
  return request("/api/audit/verify", csrf, verifyResultSchema, { method: "POST" });
}

// Time formatting and the plan path moved into the UI package with the components that use them.
export { formatTime, planPath, type TimeFormat } from "@infra-plane/ui/lib/format";

// ---- Workload runtime (spec 044) ----

export type { LogPage, RuntimeHostState, StackDetail };

/** Every configured runtime host. A deployment with no runtime answers 404; that reads as none. */
export async function getRuntimeHosts(): Promise<RuntimeHostState[]> {
  try {
    return await request("/api/runtime/hosts", null, runtimeHostListSchema);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return [];
    throw e;
  }
}

/** One stack's detail; null when the host or the stack is not known. */
export async function getStackDetail(host: string, stack: string): Promise<StackDetail | null> {
  try {
    return await request(
      `/api/runtime/hosts/${encodeURIComponent(host)}/stacks/${encodeURIComponent(stack)}`,
      null,
      stackDetailSchema,
    );
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

export const workloadLogsPath = (host: string, workloadId: string): string =>
  `/api/runtime/hosts/${encodeURIComponent(host)}/workloads/${encodeURIComponent(workloadId)}/logs`;

export function getWorkloadLogs(
  host: string,
  workloadId: string,
  query: { tail?: number; q?: string },
): Promise<LogPage> {
  const params = new URLSearchParams();
  if (query.tail !== undefined) params.set("tail", String(query.tail));
  if (query.q) params.set("q", query.q);
  const qs = params.toString();
  return request(`${workloadLogsPath(host, workloadId)}${qs ? `?${qs}` : ""}`, null, logPageSchema);
}

/** "Restart" / "Stop" on a workload: a plan, never a write on click. */
export function createWorkloadPlan(
  action: "workload.restart" | "workload.stop",
  host: string,
  workloadId: string,
  csrf: string | null,
): Promise<Plan> {
  return request("/api/plans", csrf, planSchema, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, host, workloadId, params: {} }),
  });
}

export interface TimelineFilter {
  from?: string;
  to?: string;
  entity?: string;
  kind?: string[];
  actor?: string;
  q?: string;
  /** `plan`: one entry per plan (spec 145). */
  group?: "plan";
  limit?: number;
  cursor?: string | null;
}

/** GET /api/timeline. `kind` is sent repeated. */
export function listTimeline(filter: TimelineFilter): Promise<TimelinePage> {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(filter)) {
    if (k === "kind") continue;
    if (v !== undefined && v !== null && v !== "") q.set(k, String(v));
  }
  for (const kind of filter.kind ?? []) q.append("kind", kind);
  return request(`/api/timeline?${q.toString()}`, null, timelinePageSchema);
}

// ---- Agent runtimes and runs (spec 052) ----

export type AgentRuntime = AgentRuntimeView;
export type {
  AddAgentRuntimeRequest,
  AgentRuntimeCheck,
  AgentRuntimeList,
  CreatedAgentRuntime,
  RunList,
  RunPullRequestView,
  RunView,
  StartRunRequest,
};

export function listAgentRuntimes(): Promise<AgentRuntimeList> {
  return request("/api/agents/runtimes", null, agentRuntimeListSchema);
}

export function addAgentRuntime(
  input: AddAgentRuntimeRequest,
  csrf: string | null,
): Promise<CreatedAgentRuntime> {
  return request("/api/agents/runtimes", csrf, createdAgentRuntimeSchema, jsonPost(input));
}

export async function revokeAgentRuntime(id: string, csrf: string | null): Promise<AgentRuntime> {
  const body = await request(
    `/api/agents/runtimes/${encodeURIComponent(id)}/revoke`,
    csrf,
    revokedAgentRuntimeSchema,
    { method: "POST" },
  );
  return body.runtime;
}

/** Settings → Check (spec 079 D4): a cheap read on the runtime; the answer never holds a secret. */
export function checkAgentRuntime(id: string, csrf: string | null): Promise<AgentRuntimeCheck> {
  return request(
    `/api/agents/runtimes/${encodeURIComponent(id)}/check`,
    csrf,
    agentRuntimeCheckSchema,
    { method: "POST" },
  );
}

export function listRuns(cursor?: string | null): Promise<RunList> {
  const q = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  return request(`/api/agents/runs${q}`, null, runListSchema);
}

export function getRun(id: string): Promise<RunView> {
  return request(`/api/agents/runs/${encodeURIComponent(id)}`, null, runSchema);
}

/** The fix pull requests a run opened (spec 117 D10), newest first. */
export async function getRunPullRequests(id: string): Promise<RunPullRequestView[]> {
  const res = await request(
    `/api/agents/runs/${encodeURIComponent(id)}/pull-requests`,
    null,
    runPullRequestListSchema,
  );
  return res.pullRequests;
}

export function startRun(input: StartRunRequest, csrf: string | null): Promise<RunView> {
  return request("/api/agents/runs", csrf, runSchema, jsonPost(input));
}

/** Starts an investigation of an inbox item or entity (spec 053); the answer is the new run. */
export function startInvestigation(
  input: StartInvestigationRequest,
  csrf: string | null,
): Promise<RunView> {
  return request("/api/agents/investigations", csrf, runSchema, jsonPost(input));
}

/** True when an active runtime with the investigator role exists (spec 053 R2). */
export async function hasInvestigatorRuntime(): Promise<boolean> {
  try {
    const list = await listAgentRuntimes();
    return list.runtimes.some((r) => r.revokedAt === null && r.role === "investigator");
  } catch {
    // A failed read means none is offered: the button then says so.
    return false;
  }
}

export function cancelRun(id: string, csrf: string | null): Promise<RunView> {
  return request(`/api/agents/runs/${encodeURIComponent(id)}/cancel`, csrf, runSchema, {
    method: "POST",
  });
}

export const runPath = (id: string): string => `/agents/runs/${encodeURIComponent(id)}`;

// ---- Agent reports (spec 054) ----

export type ReportList = AgentReportList;
export type Report = AgentReportView;

export function listReports(cursor?: string | null): Promise<ReportList> {
  const q = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  return request(`/api/agents/reports${q}`, null, agentReportListSchema);
}

export function getReport(id: string): Promise<Report> {
  return request(`/api/agents/reports/${encodeURIComponent(id)}`, null, agentReportSchema);
}

/** "Write now": a digest of the last seven days, all sections. */
export function writeReport(csrf: string | null): Promise<Report> {
  return request("/api/agents/reports", csrf, agentReportSchema, jsonPost({}));
}

export const reportPath = (id: string): string => `/agents/reports/${encodeURIComponent(id)}`;

// ---- Answer-quality evals (spec 068) ----

export type { EvalRunList, EvalRunView, EvalSetList };

export function listEvalSets(): Promise<EvalSetList> {
  return request("/api/evals/sets", null, evalSetListSchema);
}

export function listEvalRuns(): Promise<EvalRunList> {
  return request("/api/evals/runs?limit=100", null, evalRunListSchema);
}

export function getEvalRun(id: string): Promise<EvalRunView> {
  return request(`/api/evals/runs/${encodeURIComponent(id)}`, null, evalRunViewSchema);
}

/** Starts a run and returns at once with the run in state `running`. */
export function startEvalRun(set: string, csrf: string | null): Promise<EvalRunView> {
  return request("/api/evals/runs", csrf, evalRunViewSchema, jsonPost({ set }));
}

export function cancelEvalRun(id: string, csrf: string | null): Promise<EvalRunView> {
  return request(`/api/evals/runs/${encodeURIComponent(id)}/cancel`, csrf, evalRunViewSchema, {
    method: "POST",
  });
}

// ---- Draft eval cases from conversations (spec 176 D3) ----

export type { EvalDraftAddResult, EvalDraftView };

/** Makes a draft eval case from a conversation turn, a rejected plan or a refused tool step. */
export function createEvalDraft(
  from: CreateEvalDraftRequest,
  csrf: string | null,
): Promise<EvalDraftView> {
  return request("/api/evals/drafts", csrf, evalDraftViewSchema, jsonPost(from));
}

/** Stores the edited case JSON (valid or not); the view carries its problems. */
export function putEvalDraft(
  id: string,
  body: { case: Record<string, unknown>; expectedVersion: number },
  csrf: string | null,
): Promise<EvalDraftView> {
  return request(`/api/evals/drafts/${encodeURIComponent(id)}`, csrf, evalDraftViewSchema, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** Adds the draft to a set whose file the app can write; the operator has confirmed. */
export function addEvalDraft(
  id: string,
  body: { set: string; expectedVersion: number },
  csrf: string | null,
): Promise<EvalDraftAddResult> {
  return request(
    `/api/evals/drafts/${encodeURIComponent(id)}/add`,
    csrf,
    evalDraftAddResultSchema,
    jsonPost({ ...body, confirm: true }),
  );
}

// ---- Model comparison (spec 176 D4) ----

export type { EvalMatrixList, EvalMatrixView };

export function listEvalMatrices(): Promise<EvalMatrixList> {
  return request("/api/evals/matrices", null, evalMatrixListSchema);
}

/** Starts a comparison of one set across models for one role; answers at once, state `running`. */
export function startEvalMatrix(
  body: StartEvalMatrixRequest,
  csrf: string | null,
): Promise<EvalMatrixView> {
  return request("/api/evals/matrices", csrf, evalMatrixViewSchema, jsonPost(body));
}

export function cancelEvalMatrix(id: string, csrf: string | null): Promise<EvalMatrixView> {
  return request(
    `/api/evals/matrices/${encodeURIComponent(id)}/cancel`,
    csrf,
    evalMatrixViewSchema,
    { method: "POST" },
  );
}

// ---- Unified health (spec 045) ----

export type HealthReport = HealthReportView;
export type EntityHealth = EntityHealthView;

/** GET /api/health/report. A deployment with no health source answers an empty report. */
export function getHealthReport(): Promise<HealthReport> {
  return request("/api/health/report", null, healthReportSchema);
}

/** GET /api/health/entities/:key: the entity's checks, metrics and findings, with its children's. */
export function getEntityHealth(key: string): Promise<EntityHealth> {
  return request(`/api/health/entities/${encodeURIComponent(key)}`, null, entityHealthSchema);
}

// ---- Alerts and detectors (spec 059) ----

export type NotificationSettings = NotificationSettingsView;
export type AlertGroup = AlertGroupView;

/**
 * GET /api/alerts/settings. Null when the deployment has no alerts (the routes answer 404), so the
 * Notifications section is hidden rather than shown empty.
 */
export async function getNotificationSettings(): Promise<NotificationSettings | null> {
  try {
    return await request("/api/alerts/settings", null, notificationSettingsViewSchema);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

/** GET /api/alerts/groups/:id. */
export function getAlertGroup(id: string): Promise<AlertGroup> {
  return request(`/api/alerts/groups/${encodeURIComponent(id)}`, null, alertGroupViewSchema);
}

/** POST /api/alerts/notifiers/:name/test: one test push, recorded either way. */
export function sendTestNotification(name: string, csrf: string | null): Promise<TestSendResult> {
  return request(
    `/api/alerts/notifiers/${encodeURIComponent(name)}/test`,
    csrf,
    testSendResultSchema,
    { method: "POST" },
  );
}

// ---- Host hygiene (spec 048) ----

export type HygieneEntity = HygieneEntityView;
export type HygieneReport = HygieneReportView;

/** GET /api/hygiene/:entity. A deployment with no hygiene source answers `configured: false`. */
export function getHygieneEntity(key: string): Promise<HygieneEntity> {
  return request(`/api/hygiene/${encodeURIComponent(key)}`, null, hygieneEntityViewSchema);
}

/** GET /api/hygiene: a row per host and the key table across hosts. */
export function getHygieneReport(): Promise<HygieneReport> {
  return request("/api/hygiene", null, hygieneReportSchema);
}

// ---- Service catalog and coverage (spec 046) ----

export type CatalogEntry = CatalogEntryView;
export type { CatalogList, CatalogPutRequest, Coverage };

/** GET /api/services. A deployment with no catalog answers an empty list. */
export function getServices(): Promise<CatalogList> {
  return request("/api/services", null, catalogListSchema);
}

/** One catalog entry; null when the catalog has none by that name. */
export async function getService(name: string): Promise<CatalogEntry | null> {
  try {
    return await request(`/api/services/${encodeURIComponent(name)}`, null, catalogEntrySchema);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

/** GET /api/coverage: the matrix. With no catalog, no rows. */
export function getCoverage(): Promise<Coverage> {
  return request("/api/coverage", null, coverageSchema);
}

/**
 * PUT /api/services/:name, a record write (operator, CSRF). `expectedVersion` null creates. A
 * stale version answers 409 `catalog.conflict` with `details.current` (see `conflictCurrent`).
 */
export function putService(
  name: string,
  body: CatalogPutRequest,
  csrf: string | null,
): Promise<CatalogEntry> {
  return request(`/api/services/${encodeURIComponent(name)}`, csrf, catalogEntrySchema, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** GET /api/services/:name/status-note: the operator's note on a service, or null (spec 133). */
export function getStatusNote(name: string): Promise<StatusNoteResponse> {
  return request(
    `/api/services/${encodeURIComponent(name)}/status-note`,
    null,
    statusNoteResponseSchema,
  );
}

/** PUT /api/services/:name/status-note: sets the note the household page shows (operator, CSRF). */
export function putStatusNote(
  name: string,
  body: StatusNoteInput,
  csrf: string | null,
): Promise<StatusNoteView> {
  return request(`/api/services/${encodeURIComponent(name)}/status-note`, csrf, statusNoteSchema, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** DELETE /api/services/:name/status-note: clears the note (operator, CSRF). */
export function deleteStatusNote(name: string, csrf: string | null): Promise<unknown> {
  return request(
    `/api/services/${encodeURIComponent(name)}/status-note`,
    csrf,
    statusNoteClearedSchema,
    { method: "DELETE" },
  );
}

/** GET /api/household/status: the household status page's data (spec 133). */
export function getHouseholdStatus(): Promise<HouseholdStatusView> {
  return request("/api/household/status", null, householdStatusSchema);
}

/** The stored entry a `catalog.conflict` answer carries, or null when it has none or it is unreadable. */
export function conflictCurrent(error: unknown): CatalogEntry | null {
  if (!(error instanceof ApiError) || error.code !== "catalog.conflict") return null;
  const details = error.details;
  if (typeof details !== "object" || details === null) return null;
  const parsed = catalogEntrySchema.safeParse((details as { current?: unknown }).current);
  return parsed.success ? parsed.data : null;
}

// ---- Central log store (spec 061) ----

export type LogStore = LogStoreView;
export type { LogCounts, LogQueryPage, PatternReport, QueryDraft };

/** GET /api/logs/store. 404 (no store configured) and any failure give null: the feature is absent. */
export function getLogStore(): Promise<LogStore | null> {
  return request("/api/logs/store", null, logStoreViewSchema).catch((e: unknown) => {
    if (e instanceof ApiError && e.status === 401) throw e;
    return null;
  });
}

export function queryLogs(input: LogQueryInput, csrf: string | null): Promise<LogQueryPage> {
  return request("/api/logs/query", csrf, logQueryPageSchema, jsonPost(input));
}

export function queryLogsNative(input: LogNativeInput, csrf: string | null): Promise<LogQueryPage> {
  return request("/api/logs/native", csrf, logQueryPageSchema, jsonPost(input));
}

export function countLogs(input: LogCountInput, csrf: string | null): Promise<LogCounts> {
  return request("/api/logs/count", csrf, logCountsSchema, jsonPost(input));
}

export function draftLogQuery(input: LogDraftInput, csrf: string | null): Promise<QueryDraft> {
  return request("/api/logs/draft", csrf, queryDraftSchema, jsonPost(input));
}

export function getNewSince(query: NewSinceQuery = {}): Promise<PatternReport> {
  const p = new URLSearchParams();
  if (query.entity) p.set("entity", query.entity);
  if (query.hours) p.set("hours", String(query.hours));
  const qs = p.toString();
  return request(`/api/logs/new-since${qs ? `?${qs}` : ""}`, null, patternReportSchema);
}
// ---- Storage health (spec 060) ----

export type {
  ForecastDetail,
  InstanceShares,
  MountProbeStatusView,
  RescanResult,
  ShareDetail,
  ShareEntry,
  ShareView,
  StorageInstanceView,
};
export type StorageReportView = StorageReport;

/** A deployment with no storage answers 404 on every storage route; that reads as none. */
async function orAbsent<T>(read: () => Promise<T>, absent: T): Promise<T> {
  try {
    return await read();
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return absent;
    throw e;
  }
}

// ---- Desired vs actual (spec 056) ----

export type { DriftReport, FactDisagreement, StackDrift };

/** GET /api/drift. A deployment with no desired-state source answers an empty report. */
export function getDriftReport(): Promise<DriftReport> {
  return request("/api/drift", null, driftReportSchema);
}

/** One stack's three-way view; null when no source or runtime knows the stack. */
export async function getStackDrift(host: string, stack: string): Promise<StackDrift | null> {
  try {
    return await request(
      `/api/drift/${encodeURIComponent(host)}/${encodeURIComponent(stack)}`,
      null,
      stackDriftSchema,
    );
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

export const getStorageInstances = (): Promise<StorageInstanceView[]> =>
  orAbsent(() => request("/api/storage/instances", null, storageInstanceViewSchema.array()), []);

export const getStorageProbes = (): Promise<MountProbeStatusView[]> =>
  orAbsent(() => request("/api/storage/probes", null, mountProbeStatusSchema.array()), []);

export const getStorageShares = (): Promise<ShareView[]> =>
  orAbsent(() => request("/api/storage/shares", null, shareViewSchema.array()), []);

/** The report, or null when no storage is configured. */
export const getStorageReport = (): Promise<StorageReportView | null> =>
  orAbsent(() => request("/api/storage/report", null, storageReportSchema), null);

/** One share with its forecast; null when storage is absent or the share is not known. */
export const getStorageShare = (instance: string, share: string): Promise<ShareDetail | null> =>
  orAbsent(
    () =>
      request(
        `/api/storage/shares/${encodeURIComponent(instance)}/${encodeURIComponent(share)}`,
        null,
        shareDetailSchema,
      ),
    null,
  );

/** The forecast of a share, volume or VM disk; null when there is none to read. */
export const getStorageForecast = (subject: string): Promise<ForecastDetail | null> =>
  orAbsent(
    () =>
      request(`/api/storage/forecast/${encodeURIComponent(subject)}`, null, forecastDetailSchema),
    null,
  );

/** One instance's shares, discovered and declared; null when storage or the instance is absent. */
export const getInstanceShares = (instance: string): Promise<InstanceShares | null> =>
  orAbsent(
    () =>
      request(
        `/api/storage/instances/${encodeURIComponent(instance)}/shares`,
        null,
        instanceSharesSchema,
      ),
    null,
  );

/** POST /api/storage/rescan: re-reads one instance, or every instance when `instance` is absent. */
export function rescanStorage(instance: string | null, csrf: string | null): Promise<RescanResult> {
  return request("/api/storage/rescan", csrf, rescanResultSchema, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(instance === null ? {} : { instance }),
  });
}

/** Declares a share on an instance (or changes its note or disabled flag). Operator only. */
export function declareShare(
  instance: string,
  body: { name: string; note?: string | null; disabled?: boolean },
  csrf: string | null,
): Promise<ShareEntry> {
  return request(
    `/api/storage/instances/${encodeURIComponent(instance)}/declared-shares`,
    csrf,
    shareEntrySchema,
    { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
  );
}

/** Removes a declaration the app holds; a declaration from the file is refused (409). */
export async function removeDeclaredShare(
  instance: string,
  name: string,
  csrf: string | null,
): Promise<void> {
  await request(
    `/api/storage/instances/${encodeURIComponent(instance)}/declared-shares/${encodeURIComponent(name)}`,
    csrf,
    declaredShareRemovedSchema,
    { method: "DELETE" },
  );
}

/** "Remount" on a declared client mount: a plan, never a write on click. */
export function createRemountPlan(
  params: { host: string; mountPoint: string; share: string },
  csrf: string | null,
): Promise<Plan> {
  return request("/api/plans", csrf, planSchema, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "storage.remount", params }),
  });
}

/** GET /api/services/:name/disagreements: catalog facts that live state contradicts. */
export function getServiceDisagreements(name: string): Promise<FactDisagreement[]> {
  return request(
    `/api/services/${encodeURIComponent(name)}/disagreements`,
    null,
    factDisagreementSchema.array(),
  );
}

// ---- Dependency map (spec 055) ----

export type { BlastRadiusView, DependenciesResponse, DependencyGraphView };

/** GET /api/dependencies?entity=<key>: what the entity needs and what needs it. */
export function getDependencies(key: string): Promise<DependenciesResponse> {
  return request(
    `/api/dependencies?entity=${encodeURIComponent(key)}`,
    null,
    dependenciesResponseSchema,
  );
}

/** GET /api/map: the whole graph, entities and edges, with the sources that were missing. */
export function getDependencyMap(): Promise<DependencyGraphView> {
  return request("/api/map", null, dependencyGraphSchema);
}

/** GET /api/knowledge-graph: the dependency map around one entity with the documents about it (spec 132). */
export function getKnowledgeGraph(opts: {
  focus?: string;
  depth?: 1 | 2;
  hints?: boolean;
}): Promise<KnowledgeGraphView> {
  const q = new URLSearchParams();
  if (opts.focus) q.set("focus", opts.focus);
  if (opts.depth) q.set("depth", String(opts.depth));
  if (opts.hints !== undefined) q.set("hints", String(opts.hints));
  const qs = q.toString();
  return request(`/api/knowledge-graph${qs ? `?${qs}` : ""}`, null, knowledgeGraphViewSchema);
}

/** GET /api/blast-radius: what an action on the entity takes with it (default: it goes away). */
export function getBlastRadius(key: string, action?: PlanAction): Promise<BlastRadiusView> {
  const query = `entity=${encodeURIComponent(key)}${action ? `&action=${encodeURIComponent(action)}` : ""}`;
  return request(`/api/blast-radius?${query}`, null, blastRadiusSchema);
}

// ---- Restore drills (spec 049) ----

export type { DrillsResponse };

/** GET /api/drills?subject=: the drills of one subject, the declared checks and the leftovers. */
export function getDrills(subject: string): Promise<DrillsResponse> {
  return request(`/api/drills?subject=${encodeURIComponent(subject)}`, null, drillsResponseSchema);
}

/** "Plan a drill": a `drill.run` plan for the VM; nothing runs until the plan is approved. */
export function createDrillPlan(vmid: number, csrf: string | null): Promise<Plan> {
  return createPlan("drill.run", vmid, {}, csrf);
}

/** "Plan a drill" for a service (spec 082): a `drill.run` plan naming `service:<name>`. */
export function createServiceDrillPlan(subject: string, csrf: string | null): Promise<Plan> {
  return request("/api/plans", csrf, planSchema, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "drill.run", params: { subject } }),
  });
}

/** "Renew" on an expiry item (spec 111): a `cert.renew` plan naming the item. */
export function createCertRenewPlan(item: string, csrf: string | null): Promise<Plan> {
  return request("/api/plans", csrf, planSchema, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "cert.renew", params: { item } }),
  });
}

/** "Plan a drill clean-up": a `drill.cleanup` plan for a target a drill left behind. */
export function createDrillCleanupPlan(targetId: string, csrf: string | null): Promise<Plan> {
  return request("/api/plans", csrf, planSchema, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "drill.cleanup", params: { targetId } }),
  });
}

// ---- Context engines (spec 082) ----

export type { EngineDetail, EngineList, EngineSummary };

/** The engine list. A failed read rejects; none configured is an empty list. */
export function getEngines(): Promise<EngineList> {
  return request("/api/engines", null, engineListSchema);
}

/** One engine's Overview facts; null when no engine has the name. */
export function getEngine(name: string): Promise<EngineDetail | null> {
  return orAbsent(
    () => request(`/api/engines/${encodeURIComponent(name)}`, null, engineDetailSchema),
    null,
  );
}

/** The Retrieval tab (spec 084); null when no engine has the name. */
export function getEngineRetrieval(name: string): Promise<EngineRetrieval | null> {
  return orAbsent(
    () =>
      request(`/api/engines/${encodeURIComponent(name)}/retrieval`, null, engineRetrievalSchema),
    null,
  );
}

/** The Health tab (spec 085); null when no engine has the name. */
export function getEngineHealth(name: string): Promise<EngineHealth | null> {
  return orAbsent(
    () => request(`/api/engines/${encodeURIComponent(name)}/health`, null, engineHealthSchema),
    null,
  );
}

/** Try a search (spec 083): one query against one engine. A failing engine is an outcome, not an error. */
export function trySearchEngine(
  name: string,
  query: string,
  csrf: string | null,
): Promise<EngineSearchResult> {
  return request(
    `/api/engines/${encodeURIComponent(name)}/search`,
    csrf,
    engineSearchResultSchema,
    jsonPost({ query }),
  );
}

/** Fetch one item of one engine (spec 083). */
export function tryFetchEngineItem(
  name: string,
  id: string,
  csrf: string | null,
): Promise<EngineFetchResult> {
  return request(
    `/api/engines/${encodeURIComponent(name)}/fetch`,
    csrf,
    engineFetchResultSchema,
    jsonPost({ id }),
  );
}

// ---- Patching (spec 063) ----

/** "Plan security updates" / "Plan all updates": a `host.patch` plan for a VM; nothing runs until approved. */
export function createHostPatchPlan(
  vmid: number,
  scope: "all" | "security",
  csrf: string | null,
): Promise<Plan> {
  return createPlan("host.patch", vmid, { scope }, csrf);
}

/** "Plan a reboot": the existing `vm.reboot` plan, which an operator approves on its own. */
export function createRebootPlan(vmid: number, csrf: string | null): Promise<Plan> {
  return createPlan("vm.reboot", vmid, {}, csrf);
}

// ---- Expiry watch (spec 065) ----

export type { ExpiryReportView, ExpiryWindowsPatch, ExpiryWindowsView };

/** GET /api/expiry: items soonest first, tunnels, each source's status and the windows in force. */
export function getExpiryReport(): Promise<ExpiryReportView> {
  return request("/api/expiry", null, expiryReportViewSchema);
}

/** GET /api/expiry/windows: the effective windows, the file's baseline and the app's overrides. */
export function getExpiryWindows(): Promise<ExpiryWindowsView> {
  return request("/api/expiry/windows", null, expiryWindowsViewSchema);
}

/**
 * PUT /api/expiry/windows. `expectedVersion` is the version the editor saw (null: no override
 * yet); `windows: {}` clears the overrides. A stale version answers 409 `expiry.conflict`.
 */
export function putExpiryWindows(
  windows: ExpiryWindowsPatch,
  expectedVersion: number | null,
  csrf: string | null,
): Promise<ExpiryWindowsView> {
  return request("/api/expiry/windows", csrf, expiryWindowsViewSchema, {
    ...jsonPost({ expectedVersion, windows }),
    method: "PUT",
  });
}

// ---- Host access (spec 064) ----

export type { HostAccessFields, HostAccessList, HostAccessTestResult, HostAccessView };

const hostAccessPath = (entity: string) => `/api/host-access/${encodeURIComponent(entity)}`;

/** GET /api/host-access: the effective hosts, each field with its source, and `mode`/`readOnly`. */
export function getHostAccess(): Promise<HostAccessList> {
  return request("/api/host-access", null, hostAccessListSchema);
}

/**
 * PUT /api/host-access/:entity. `expectedVersion` is the version the editor saw (null creates). A
 * stale version answers 409 `host_access.conflict` with the stored host in `details.current`.
 */
export function putHostAccess(
  entity: string,
  fields: HostAccessFields,
  expectedVersion: number | null,
  csrf: string | null,
): Promise<HostAccessView> {
  return request(
    hostAccessPath(entity),
    csrf,
    hostAccessViewSchema,
    jsonPost({ ...fields, expectedVersion }),
  );
}

const hostAccessToggle = (
  entity: string,
  verb: "disable" | "enable",
  expectedVersion: number | null,
  csrf: string | null,
) =>
  request(
    `${hostAccessPath(entity)}/${verb}`,
    csrf,
    hostAccessViewSchema,
    jsonPost({ expectedVersion }),
  );

/** POST /api/host-access/:entity/disable. */
export function disableHostAccess(entity: string, version: number | null, csrf: string | null) {
  return hostAccessToggle(entity, "disable", version, csrf);
}

/** POST /api/host-access/:entity/enable. */
export function enableHostAccess(entity: string, version: number | null, csrf: string | null) {
  return hostAccessToggle(entity, "enable", version, csrf);
}

/** DELETE /api/host-access/:entity: drops the app record. `host` is null when the host is gone. */
export function resetHostAccess(
  entity: string,
  version: number | null,
  csrf: string | null,
): Promise<HostAccessResetResult> {
  return request(hostAccessPath(entity), csrf, hostAccessResetResultSchema, {
    ...jsonPost({ expectedVersion: version }),
    method: "DELETE",
  });
}

/** POST /api/host-access/:entity/test: one read-only collection; nothing is stored. */
export function testHostAccess(entity: string, csrf: string | null): Promise<HostAccessTestResult> {
  return request(`${hostAccessPath(entity)}/test`, csrf, hostAccessTestResultSchema, {
    method: "POST",
  });
}

/** The stored host a 409 `host_access.conflict` carries, or null. */
export function hostAccessConflictCurrent(error: unknown): HostAccessView | null {
  if (!(error instanceof ApiError) || error.code !== "host_access.conflict") return null;
  const details = error.details;
  if (typeof details !== "object" || details === null) return null;
  const parsed = hostAccessViewSchema.safeParse((details as { current?: unknown }).current);
  return parsed.success ? parsed.data : null;
}

// ---- Audit export (spec 123) ----

export type { AuditExportFields, AuditExportResetResult, AuditExportView };

/** GET /api/audit-export: the push settings with each part's source, the cursor and the last error. */
export function getAuditExport(): Promise<AuditExportView> {
  return request("/api/audit-export", null, auditExportViewSchema);
}

/**
 * PUT /api/audit-export. `expectedVersion` is the record version the editor saw (null creates). A
 * stale version answers 409 `audit_export.conflict` with the stored settings in `details.current`.
 */
export function putAuditExport(
  fields: AuditExportFields,
  expectedVersion: number | null,
  csrf: string | null,
): Promise<AuditExportView> {
  return request("/api/audit-export", csrf, auditExportViewSchema, {
    ...jsonPost({ ...fields, expectedVersion }),
    method: "PUT",
  });
}

/** DELETE /api/audit-export: drops the app's record; the file's settings stand. */
export function resetAuditExport(
  version: number | null,
  csrf: string | null,
): Promise<AuditExportResetResult> {
  return request("/api/audit-export", csrf, auditExportResetResultSchema, {
    ...jsonPost({ expectedVersion: version }),
    method: "DELETE",
  });
}

/** What a span download reports: the file's text and how the server stopped. */
export interface AuditSpansDownload {
  readonly text: string;
  readonly rows: number;
  readonly limit: number;
  readonly truncated: boolean;
  readonly nextToSeq: number | null;
}

/** GET /api/audit/export: OTLP JSON for a range of the audit log (at most `limit` rows). */
export async function downloadAuditSpans(query: AuditExportQuery): Promise<AuditSpansDownload> {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v) params.set(k, v);
  const response = await fetch(`/api/audit/export?${params}`, { credentials: "same-origin" });
  if (!response.ok) {
    const { code, message, details } = await readErrorEnvelope(response);
    throw new ApiError(
      `Request failed (${response.status})${message === null ? "" : `: ${message}`}`,
      response.status,
      code,
      details,
      message,
    );
  }
  const next = response.headers.get("x-export-next-to-seq");
  return {
    text: await response.text(),
    rows: Number(response.headers.get("x-export-rows") ?? 0),
    limit: Number(response.headers.get("x-export-limit") ?? 0),
    truncated: response.headers.get("x-export-truncated") === "true",
    nextToSeq: next === null ? null : Number(next),
  };
}

/** The stored settings a 409 `audit_export.conflict` carries, or null. */
export function auditExportConflictCurrent(error: unknown): AuditExportView | null {
  if (!(error instanceof ApiError) || error.code !== "audit_export.conflict") return null;
  const details = error.details;
  if (typeof details !== "object" || details === null) return null;
  const parsed = auditExportViewSchema.safeParse((details as { current?: unknown }).current);
  return parsed.success ? parsed.data : null;
}

// ---- Wikis (spec 121) ----

export type { WikiFields, WikiList, WikiRemoveResult, WikiView };

const wikiPath = (name: string) => `/api/wikis/${encodeURIComponent(name)}`;

/** GET /api/wikis: the bundled wiki and the configured ones, with origin, notes, version, problems. */
export function getWikis(): Promise<WikiList> {
  return request("/api/wikis", null, wikiListSchema);
}

/**
 * PUT /api/wikis/:name. `expectedVersion` is the record version the editor saw (null creates). A
 * stale version answers 409 `wiki.conflict` with the stored wiki in `details.current`.
 */
export function putWiki(
  name: string,
  fields: WikiFields,
  expectedVersion: number | null,
  csrf: string | null,
): Promise<WikiView> {
  return request(wikiPath(name), csrf, wikiViewSchema, {
    ...jsonPost({ ...fields, expectedVersion }),
    method: "PUT",
  });
}

/** DELETE /api/wikis/:name: drops the app record. `wiki` is null when the wiki is gone. */
export function removeWiki(
  name: string,
  version: number | null,
  csrf: string | null,
): Promise<WikiRemoveResult> {
  return request(wikiPath(name), csrf, wikiRemoveResultSchema, {
    ...jsonPost({ expectedVersion: version }),
    method: "DELETE",
  });
}

/** The stored wiki a 409 `wiki.conflict` carries, or null. */
export function wikiConflictCurrent(error: unknown): WikiView | null {
  if (!(error instanceof ApiError) || error.code !== "wiki.conflict") return null;
  const details = error.details;
  if (typeof details !== "object" || details === null) return null;
  const parsed = wikiViewSchema.safeParse((details as { current?: unknown }).current);
  return parsed.success ? parsed.data : null;
}

// ---- MCP servers behind the gateway (spec 077) ----

export type {
  McpBundleFields,
  McpBundleList,
  McpBundleResetResult,
  McpBundleView,
  McpUpstreamCheckResult,
  McpUpstreamFields,
  McpUpstreamList,
  McpUpstreamResetResult,
  McpUpstreamView,
};

const mcpUpstreamPath = (name: string) => `/api/mcp-upstreams/${encodeURIComponent(name)}`;

/** GET /api/mcp-upstreams: the effective servers, each field with its source. */
export function getMcpUpstreams(): Promise<McpUpstreamList> {
  return request("/api/mcp-upstreams", null, mcpUpstreamListSchema);
}

/** PUT /api/mcp-upstreams/:name. A stale version answers 409 `mcp_upstream.conflict`. */
export function putMcpUpstream(
  name: string,
  fields: McpUpstreamFields,
  expectedVersion: number | null,
  csrf: string | null,
): Promise<McpUpstreamView> {
  return request(mcpUpstreamPath(name), csrf, mcpUpstreamViewSchema, {
    ...jsonPost({ ...fields, expectedVersion }),
    method: "PUT",
  });
}

const mcpUpstreamToggle = (
  name: string,
  verb: "disable" | "enable",
  expectedVersion: number | null,
  csrf: string | null,
) =>
  request(
    `${mcpUpstreamPath(name)}/${verb}`,
    csrf,
    mcpUpstreamViewSchema,
    jsonPost({ expectedVersion }),
  );

export function disableMcpUpstream(name: string, version: number | null, csrf: string | null) {
  return mcpUpstreamToggle(name, "disable", version, csrf);
}

export function enableMcpUpstream(name: string, version: number | null, csrf: string | null) {
  return mcpUpstreamToggle(name, "enable", version, csrf);
}

/** DELETE /api/mcp-upstreams/:name: drops the app record; `upstream` is null when it is gone. */
export function resetMcpUpstream(
  name: string,
  version: number | null,
  csrf: string | null,
): Promise<McpUpstreamResetResult> {
  return request(mcpUpstreamPath(name), csrf, mcpUpstreamResetResultSchema, {
    ...jsonPost({ expectedVersion: version }),
    method: "DELETE",
  });
}

/** POST /api/mcp-upstreams/:name/check: initialize and tools/list; nothing is stored. */
export function checkMcpUpstream(
  name: string,
  csrf: string | null,
): Promise<McpUpstreamCheckResult> {
  return request(`${mcpUpstreamPath(name)}/check`, csrf, mcpUpstreamCheckResultSchema, {
    method: "POST",
  });
}

/** The stored server a 409 `mcp_upstream.conflict` carries, or null. */
export function mcpUpstreamConflictCurrent(error: unknown): McpUpstreamView | null {
  if (!(error instanceof ApiError) || error.code !== "mcp_upstream.conflict") return null;
  const details = error.details;
  if (typeof details !== "object" || details === null) return null;
  const parsed = mcpUpstreamViewSchema.safeParse((details as { current?: unknown }).current);
  return parsed.success ? parsed.data : null;
}

const mcpBundlePath = (name: string) => `/api/mcp-bundles/${encodeURIComponent(name)}`;

/** GET /api/gateway-callers: whether OAuth callers and delegation are on (spec 180). */
export function getGatewayCallers(): Promise<GatewayCallerAuthStatus> {
  return request("/api/gateway-callers", null, gatewayCallerAuthStatusSchema);
}

/** GET /api/mcp-bundles: the effective bundles, each field with its source and limit status. */
export function getMcpBundles(): Promise<McpBundleList> {
  return request("/api/mcp-bundles", null, mcpBundleListSchema);
}

/** PUT /api/mcp-bundles/:name. A stale version answers 409 `mcp_bundle.conflict`. */
export function putMcpBundle(
  name: string,
  fields: McpBundleFields,
  expectedVersion: number | null,
  csrf: string | null,
): Promise<McpBundleView> {
  return request(mcpBundlePath(name), csrf, mcpBundleViewSchema, {
    ...jsonPost({ ...fields, expectedVersion }),
    method: "PUT",
  });
}

export function toggleMcpBundle(
  name: string,
  verb: "disable" | "enable",
  version: number | null,
  csrf: string | null,
): Promise<McpBundleView> {
  return request(
    `${mcpBundlePath(name)}/${verb}`,
    csrf,
    mcpBundleViewSchema,
    jsonPost({ expectedVersion: version }),
  );
}

/** DELETE /api/mcp-bundles/:name: drops the app record; `bundle` is null when it is gone. */
export function resetMcpBundle(
  name: string,
  version: number | null,
  csrf: string | null,
): Promise<McpBundleResetResult> {
  return request(mcpBundlePath(name), csrf, mcpBundleResetResultSchema, {
    ...jsonPost({ expectedVersion: version }),
    method: "DELETE",
  });
}

// ---- Secret inventory (spec 057): names, sources, ages and states; never a value ----

export type { SecretInventory };

/** GET /api/secrets, or one stack's or service's rows with `entity`. No source answers an empty inventory. */
export function getSecrets(entity?: string): Promise<SecretInventory> {
  const q = entity ? `?entity=${encodeURIComponent(entity)}` : "";
  return request(`/api/secrets${q}`, null, secretInventorySchema);
}

// ---- Credential broker (spec 115): adapters, root sources by name, and recent credential ids ----

export type { CredentialsView };

/** GET /api/credentials: names, ids and times only; a credential's value is never sent. */
export function getCredentials(): Promise<CredentialsView> {
  return request("/api/credentials", null, credentialsViewSchema);
}

// ---- Adapter plugins (spec 126): the configured out-of-process plugins and Check ----

export type { PluginCheck, PluginsView };

/** GET /api/plugins: each plugin's name, URL host and the ports it fills; no token. */
export function getPlugins(): Promise<PluginsView> {
  return request("/api/plugins", null, pluginsViewSchema);
}

/** POST /api/plugins/:name/check: runs plugin.describe; nothing is written to the plugin. */
export function checkPlugin(name: string, csrf: string | null): Promise<PluginCheck> {
  return request(`/api/plugins/${encodeURIComponent(name)}/check`, csrf, pluginCheckSchema, {
    method: "POST",
  });
}

/** GET /api/realm: the effective configuration with each part's source; no secret value (spec 125). */
export function getRealm(): Promise<RealmView> {
  return request("/api/realm", null, realmViewSchema);
}

// ---- Deploys (spec 058): history, and the plans a deploy and a rollback make ----

export type { DeploysResponse };

/** GET /api/deploys: the stack's deploys, newest first, with the runner that serves it. */
export function getDeploys(host: string, stack: string): Promise<DeploysResponse> {
  return request(
    `/api/deploys?stack=${encodeURIComponent(`${host}/${stack}`)}`,
    null,
    deploysResponseSchema,
  );
}

/**
 * "Deploy" on a stack, and "Roll back to this" on one of its deploys: a plan, never a write on
 * click. `revision` is the revision to return to for a rollback; a deploy goes to the declared one.
 */
export function createStackPlan(
  action: "stack.deploy" | "stack.rollback",
  host: string,
  stack: string,
  csrf: string | null,
  revision?: string,
): Promise<Plan> {
  return request("/api/plans", csrf, planSchema, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      action,
      host,
      stack,
      params: revision === undefined ? {} : { revision },
    }),
  });
}

// ---- Scheduled drift checks (spec 073): the latest runs, one run, and the per-stack reconcile switch ----

export type { DriftChecksResponse, DriftCheckView, ReconcileView };

/** GET /api/drift-checks: the latest checks, newest first, counts only. No source answers an empty list. */
export function getDriftChecks(limit = 10): Promise<DriftChecksResponse> {
  return request(`/api/drift-checks?limit=${limit}`, null, driftChecksResponseSchema);
}

/** GET /api/drift-checks/:id: one run with its findings; null when its id is unknown (or reused). */
export async function getDriftCheck(id: string): Promise<DriftCheckView | null> {
  try {
    return await request(`/api/drift-checks/${encodeURIComponent(id)}`, null, driftCheckSchema);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

const reconcilePath = (host: string, stack: string): string =>
  `/api/stacks/${encodeURIComponent(host)}/${encodeURIComponent(stack)}/reconcile`;

/** The stack's reconcile setting and what applies; null when drift checks are not configured. */
export async function getReconcile(host: string, stack: string): Promise<ReconcileView | null> {
  try {
    return await request(reconcilePath(host, stack), null, reconcileViewSchema);
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 422)) return null;
    throw e;
  }
}

/** PUT: switches reconcile on or off for the stack. Operator only; it records a setting, nothing runs. */
export function setReconcile(
  host: string,
  stack: string,
  enabled: boolean,
  csrf: string | null,
): Promise<ReconcileView> {
  return request(reconcilePath(host, stack), csrf, reconcileViewSchema, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ enabled }),
  });
}

// ---- Proxy routes and DNS records (spec 074): rows against the declarations, and the sync plans ----

export type { NetworkSource, RecordsResponse, RoutesResponse };

/** GET /api/network/routes: the declared and live route files; `proxy` keeps one instance. */
export function getNetworkRoutes(proxy?: string): Promise<RoutesResponse> {
  const q = proxy ? `?proxy=${encodeURIComponent(proxy)}` : "";
  return request(`/api/network/routes${q}`, null, routesResponseSchema);
}

/** GET /api/network/records: the declared and live DNS records; `dns` keeps one instance. */
export function getNetworkRecords(dns?: string): Promise<RecordsResponse> {
  const q = dns ? `?dns=${encodeURIComponent(dns)}` : "";
  return request(`/api/network/records${q}`, null, recordsResponseSchema);
}

/** Plans a sync of one proxy (`route.sync`) or DNS instance (`dns.sync`). Nothing is written until an operator applies it. */
export function createNetworkPlan(
  action: "route.sync" | "dns.sync",
  instance: string,
  csrf: string | null,
): Promise<Plan> {
  return request("/api/plans", csrf, planSchema, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      action,
      params: { [action === "route.sync" ? "proxy" : "dns"]: instance },
    }),
  });
}

// ---- Provision a VM through IaC (spec 076): profiles, preview, the draft pull request's confirm card, proposals ----

export type {
  HvTemplatesResponse,
  ProvisioningProfilesResponse,
  ProvisioningProfileView,
  VmPreview,
  VmProposalsResponse,
  VmProposalView,
};

/** GET /api/provisioning/profiles: each profile with its fields and the options its pickers offer. */
export function getProvisioningProfiles(): Promise<ProvisioningProfilesResponse> {
  return request("/api/provisioning/profiles", null, provisioningProfilesResponseSchema);
}

/** Renders the file, the cloud-init preview and the speculative plan. Nothing is written anywhere. */
export function previewVm(
  profile: string,
  values: Readonly<Record<string, unknown>>,
  csrf: string | null,
): Promise<VmPreview> {
  return request("/api/provisioning/preview", csrf, vmPreviewSchema, jsonPost({ profile, values }));
}

/**
 * "Open draft PR": prepares the confirm card (the file diff, the plan, the cloud-init) on an answer
 * of the operator. Nothing is written to the forge until the confirmation is settled with
 * `settleConfirmation`. Operator only.
 */
export function proposeVm(
  profile: string,
  values: Readonly<Record<string, unknown>>,
  csrf: string | null,
): Promise<CaptureSubmitResponse> {
  return request(
    "/api/provisioning/propose",
    csrf,
    captureSubmitResponseSchema,
    jsonPost({ profile, values }),
  );
}

export function getVmProposals(): Promise<VmProposalsResponse> {
  return request("/api/vm-proposals", null, vmProposalsResponseSchema);
}

/** One proposal; null when there is none with that id. */
export async function getVmProposal(id: string): Promise<VmProposalView | null> {
  try {
    return await request(`/api/vm-proposals/${encodeURIComponent(id)}`, null, vmProposalSchema);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

// ---- Image updates (spec 075): findings, their sources, and the bump pull request's confirm card ----

export type { ImageSourceState, ImageUpdatesResponse, ImageUpdateView };

/** GET /api/image-updates: the findings with summary and proposal, each source's state, the last read. */
export function getImageUpdates(): Promise<ImageUpdatesResponse> {
  return request("/api/image-updates", null, imageUpdatesResponseSchema);
}

/** GET /api/image-updates/:id: one finding; null when it is gone (resolved at the last read). */
export async function getImageUpdate(id: string): Promise<ImageUpdateView | null> {
  try {
    return await request(
      `/api/image-updates/${encodeURIComponent(id)}`,
      null,
      imageUpdateViewSchema,
    );
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

/** The hypervisor's VM templates with the VMs cloned from them (`supported` false: it cannot say). */
export function getHypervisorTemplates(): Promise<HvTemplatesResponse> {
  return request("/api/hypervisor/templates", null, hvTemplatesResponseSchema);
}

/** Plans the apply of a merged proposal (`iac.apply`). Nothing runs until an operator approves and applies it. */
export function createIacApplyPlan(proposalId: string, csrf: string | null): Promise<Plan> {
  return request(
    "/api/plans",
    csrf,
    planSchema,
    jsonPost({
      action: "iac.apply",
      params: { proposal: proposalId },
    }),
  );
} /**
 * "Open bump PR": prepares the confirm card (the file diff) on an answer of the operator. Nothing is
 * written to the forge until the confirmation is settled with `settleConfirmation`. Operator only.
 */
export function proposeImageBump(id: string, csrf: string | null): Promise<CaptureSubmitResponse> {
  return request(
    `/api/image-updates/${encodeURIComponent(id)}/bump`,
    csrf,
    captureSubmitResponseSchema,
    { method: "POST", headers: { "content-type": "application/json" }, body: "{}" },
  );
}

// ---- Skipped disks (spec 081) ----

const backupSkipPath = (vmid: number, disk: string) =>
  `/api/backup-skip/${vmid}/${encodeURIComponent(disk)}`;

/** GET /api/backup-skip: the effective skip list, each entry with its source and its state. */
export function getBackupSkip(): Promise<BackupSkipList> {
  return request("/api/backup-skip", null, backupSkipListSchema);
}

/** PUT /api/backup-skip/:vmid/:disk: writes the app record as given; an empty record drops it. */
export function putBackupSkip(
  vmid: number,
  disk: string,
  fields: BackupSkipFields,
  expectedVersion: number | null,
  csrf: string | null,
): Promise<BackupSkipWriteResult> {
  return request(backupSkipPath(vmid, disk), csrf, backupSkipWriteResultSchema, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...fields, expectedVersion }),
  });
}

/** DELETE /api/backup-skip/:vmid/:disk: removes an app entry, or disables a file entry. */
export function removeBackupSkip(
  vmid: number,
  disk: string,
  version: number | null,
  csrf: string | null,
): Promise<BackupSkipWriteResult> {
  return request(backupSkipPath(vmid, disk), csrf, backupSkipWriteResultSchema, {
    ...jsonPost({ expectedVersion: version }),
    method: "DELETE",
  });
}

// ---- Incidents and postmortem drafts (spec 066) ----

export type { IncidentView, PostmortemView };

const incidentPath = (id: string) => `/api/incidents/${encodeURIComponent(id)}`;

const incidentWrite = (path: string, csrf: string | null, body: unknown, method = "POST") =>
  request(path, csrf, incidentViewSchema, { ...jsonPost(body), method });

export function getIncident(id: string): Promise<IncidentView> {
  return request(incidentPath(id), null, incidentViewSchema);
}

/** Declares an incident from an Inbox item id or an alert group id (D2). Operator only. */
export function declareIncident(
  input: IncidentDeclareRequest,
  csrf: string | null,
): Promise<IncidentView> {
  return incidentWrite("/api/incidents", csrf, input);
}

export function acknowledgeIncident(
  id: string,
  input: IncidentAcknowledgeRequest,
  csrf: string | null,
): Promise<IncidentView> {
  return incidentWrite(`${incidentPath(id)}/acknowledge`, csrf, input);
}

export function addIncidentNote(
  id: string,
  text: string,
  version: number,
  csrf: string | null,
): Promise<IncidentView> {
  return incidentWrite(`${incidentPath(id)}/notes`, csrf, { text, expectedVersion: version });
}

/** Removes (or adds) members of the incident: alert groups, Inbox items and Timeline events. */
export function setIncidentMembers(
  id: string,
  input: {
    add?: { kind: IncidentView["members"][number]["kind"]; id: string }[];
    remove?: { kind: IncidentView["members"][number]["kind"]; id: string }[];
  },
  version: number,
  csrf: string | null,
): Promise<IncidentView> {
  return incidentWrite(`${incidentPath(id)}/members`, csrf, { ...input, expectedVersion: version });
}

export function linkIncidentPlan(
  id: string,
  planId: string,
  version: number,
  csrf: string | null,
): Promise<IncidentView> {
  return incidentWrite(`${incidentPath(id)}/plans`, csrf, { planId, expectedVersion: version });
}

export function resolveIncident(
  id: string,
  resolution: string,
  version: number,
  csrf: string | null,
): Promise<IncidentView> {
  return incidentWrite(`${incidentPath(id)}/resolve`, csrf, {
    resolution,
    expectedVersion: version,
  });
}

export function reopenIncident(
  id: string,
  version: number,
  csrf: string | null,
): Promise<IncidentView> {
  return incidentWrite(`${incidentPath(id)}/reopen`, csrf, { expectedVersion: version });
}

/** The postmortem draft, or null when the incident has none yet (404 `postmortem.not_found`). */
export async function getPostmortem(id: string): Promise<PostmortemView | null> {
  try {
    return await request(`${incidentPath(id)}/postmortem`, null, postmortemViewSchema);
  } catch (e) {
    if (e instanceof ApiError && e.code === "postmortem.not_found") return null;
    throw e;
  }
}

export function editPostmortem(
  id: string,
  input: PostmortemEditRequest,
  csrf: string | null,
): Promise<PostmortemView> {
  return request(`${incidentPath(id)}/postmortem`, csrf, postmortemViewSchema, {
    ...jsonPost(input),
    method: "PUT",
  });
}

/** Files the draft to the knowledge store. A filed one is replaced only with `confirmReplace`. */
export function filePostmortem(
  id: string,
  input: { confirmReplace?: boolean },
  csrf: string | null,
): Promise<PostmortemView> {
  return request(
    `${incidentPath(id)}/postmortem/file`,
    csrf,
    postmortemViewSchema,
    jsonPost(input),
  );
}

/** The inverse of filing: deletes the filed record from the knowledge store. */
export function unfilePostmortem(id: string, csrf: string | null): Promise<PostmortemView> {
  return request(`${incidentPath(id)}/postmortem/file`, csrf, postmortemViewSchema, {
    method: "DELETE",
  });
}

// Authorization (ADR-0100, spec 113).

/** GET /api/authz/me: what the signed-in person may do; every signed-in person may ask. */
export function getAuthzMe(): Promise<AuthzMe> {
  return request("/api/authz/me", null, authzMeSchema);
}

/** GET /api/authz: the People and access page's data (owners only). */
export function getAuthz(): Promise<AuthzOverview> {
  return request("/api/authz", null, authzOverviewSchema);
}

export function createAuthzBinding(
  input: AuthzBindingInput,
  csrf: string | null,
): Promise<AuthzBindingView> {
  return request("/api/authz/bindings", csrf, authzBindingSchema, jsonPost(input));
}

export function updateAuthzBinding(
  id: string,
  input: AuthzBindingInput,
  csrf: string | null,
): Promise<AuthzBindingView> {
  return request(`/api/authz/bindings/${encodeURIComponent(id)}`, csrf, authzBindingSchema, {
    ...jsonPost(input),
    method: "PUT",
  });
}

/** DELETE /api/authz/bindings/:id answers 204; the last owner cannot be removed (409). */
export async function deleteAuthzBinding(id: string, csrf: string | null): Promise<void> {
  const response = await fetch(`/api/authz/bindings/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: { accept: "application/json", "x-csrf-token": csrf ?? "" },
    credentials: "same-origin",
  });
  if (!response.ok) {
    const { code, message, details } = await readErrorEnvelope(response);
    const detail = message === null ? "" : `: ${message}`;
    throw new ApiError(
      `Request failed (${response.status})${detail}`,
      response.status,
      code,
      details,
      message,
    );
  }
}

export function checkAuthzAccess(
  input: CheckAccessRequest,
  csrf: string | null,
): Promise<CheckAccessResult> {
  return request("/api/authz/check", csrf, checkAccessResultSchema, jsonPost(input));
}

/** PUT /api/agent-keys/:id/tier: the most a key's agent may do (owners only). */
export async function setAgentKeyTier(
  id: string,
  tier: AuthzTierView,
  csrf: string | null,
): Promise<AgentKey> {
  const body = await request(
    `/api/agent-keys/${encodeURIComponent(id)}/tier`,
    csrf,
    revokedAgentKeySchema,
    { ...jsonPost({ tier }), method: "PUT" },
  );
  return body.key;
}

// ---- Host housekeeping (spec 110) ----

export type { NodeHousekeepingView };

/** GET /api/nodes/:node/housekeeping; null when housekeeping is not configured or does not know the node. */
export async function getNodeHousekeeping(node: string): Promise<NodeHousekeepingView | null> {
  try {
    return await request(
      `/api/nodes/${encodeURIComponent(node)}/housekeeping`,
      null,
      nodeHousekeepingSchema,
    );
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

/** "Refresh update list": a `node.updates.refresh` plan; nothing runs until an operator approves it. */
export function createNodeRefreshPlan(node: string, csrf: string | null): Promise<Plan> {
  return request(
    "/api/plans",
    csrf,
    planSchema,
    jsonPost({ action: "node.updates.refresh", params: { node } }),
  );
}

// ---- Network discovery and source of truth (spec 129) ----

export type { DeviceListView, DeviceView, DiscoveryStatusView };

/** The devices discovery found, optionally limited to one state. A failed read rejects. */
export function getDevices(state?: DeviceView["state"]): Promise<DeviceListView> {
  return request(
    `/api/discovery/devices${state ? `?state=${encodeURIComponent(state)}` : ""}`,
    null,
    deviceListViewSchema,
  );
}

/** One device, or null for an unknown key. */
export async function getDevice(key: string): Promise<DeviceView | null> {
  try {
    return await request(
      `/api/discovery/devices/${encodeURIComponent(key)}`,
      null,
      deviceViewSchema,
    );
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

export function getDiscoveryStatus(): Promise<DiscoveryStatusView> {
  return request("/api/discovery/status", null, discoveryStatusViewSchema);
}

/** "Import now": reads the source of truth at once; answers the status afterwards. */
export function importDiscovery(csrf: string | null): Promise<DiscoveryStatusView> {
  return request("/api/discovery/import", csrf, discoveryStatusViewSchema, { method: "POST" });
}

/** "Refresh": reads the passive instances at once; answers the status afterwards. */
export function observeDiscovery(csrf: string | null): Promise<DiscoveryStatusView> {
  return request("/api/discovery/observe", csrf, discoveryStatusViewSchema, { method: "POST" });
}

const planWith = (action: string, params: Record<string, unknown>, csrf: string | null) =>
  request("/api/plans", csrf, planSchema, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, params }),
  });

/** "Scan now": a `network.scan` plan for a subnet on the allow list. */
export function createNetworkScanPlan(
  subnet: string,
  probes: readonly string[] | undefined,
  csrf: string | null,
): Promise<Plan> {
  return planWith("network.scan", { subnet, ...(probes ? { probes } : {}) }, csrf);
}

/** "Adopt": a `device.adopt` plan that writes a catalog entry for the device. */
export function createDeviceAdoptPlan(
  params: { key: string; name: string; purpose: string; placementHost?: string },
  csrf: string | null,
): Promise<Plan> {
  return planWith("device.adopt", params, csrf);
}

/** "Ignore": a `device.ignore` plan; the device returns if its fingerprint changes. */
export function createDeviceIgnorePlan(
  params: { key: string; reason?: string },
  csrf: string | null,
): Promise<Plan> {
  return planWith("device.ignore", params, csrf);
}

// The weekly retrospective (spec 177). Operator session only.

/** GET /api/retrospective: whether a miner is on, and every run, newest first. */
export function listRetroRuns(): Promise<RetroListView> {
  return request("/api/retrospective", null, retroListSchema);
}

/** GET /api/retrospective/runs/:run. */
export function getRetroRun(runId: string): Promise<RetroRunView> {
  return request(`/api/retrospective/runs/${encodeURIComponent(runId)}`, null, retroRunSchema);
}

/** POST /api/retrospective/run: "Run now". A disabled or busy retrospective answers with no run. */
export function runRetroNow(csrf: string | null): Promise<RetroRunNowView> {
  return request("/api/retrospective/run", csrf, retroRunNowSchema, jsonPost({}));
}

const retroProposalPath = (runId: string, id: string) =>
  `/api/retrospective/runs/${encodeURIComponent(runId)}/proposals/${encodeURIComponent(id)}`;

/** Accepts one proposal. `opened` says the full preview was opened; a tainted one needs it. */
export function acceptRetroProposal(
  runId: string,
  id: string,
  opened: boolean,
  csrf: string | null,
): Promise<RetroDecisionView> {
  return request(
    `${retroProposalPath(runId, id)}/accept`,
    csrf,
    retroDecisionSchema,
    jsonPost({ opened }),
  );
}

/** Dismisses one proposal. */
export function dismissRetroProposal(
  runId: string,
  id: string,
  csrf: string | null,
): Promise<RetroDecisionView> {
  return request(
    `${retroProposalPath(runId, id)}/dismiss`,
    csrf,
    retroDecisionSchema,
    jsonPost({}),
  );
}

// The sandbox (spec 181, ADR-0136). Operator session only.

/** GET /api/sandboxes: the adapter, its limits, and the open and recently closed sandboxes. */
export function getSandboxes(): Promise<SandboxesResponse> {
  return request("/api/sandboxes", null, sandboxesResponseSchema);
}

/** POST /api/sandboxes/:id/close: closes one sandbox now. */
export function closeSandbox(id: string, csrf: string | null): Promise<SandboxView> {
  return request(
    `/api/sandboxes/${encodeURIComponent(id)}/close`,
    csrf,
    sandboxViewSchema,
    jsonPost({}),
  );
}

// The memory wiki (spec 179). Operator session only.

/** GET /api/memory: the adapter, where it lives and the counts. */
export function getMemoryStatus(): Promise<MemoryStatus> {
  return request("/api/memory", null, memoryStatusSchema);
}

/** GET /api/memory/notes?state=: one state's notes, newest first. */
export function listMemoryNotes(state: MemoryState): Promise<MemoryListResponse> {
  return request(
    `/api/memory/notes?state=${encodeURIComponent(state)}&limit=200`,
    null,
    memoryListResponseSchema,
  );
}

/** GET /api/memory/notes/:id. */
export function getMemoryNote(id: string): Promise<MemoryNote> {
  return request(`/api/memory/notes/${encodeURIComponent(id)}`, null, memoryNoteSchema);
}

/** POST /api/memory/notes: the operator adds a note by hand; it is filed pending like any other. */
export function createMemoryNote(
  draft: { title: string; body: string; tags: string[] },
  csrf: string | null,
): Promise<MemoryCreated> {
  return request("/api/memory/notes", csrf, memoryCreatedSchema, jsonPost(draft));
}

const memoryPath = (id: string, verb: string) =>
  `/api/memory/notes/${encodeURIComponent(id)}/${verb}`;

/** Accepts a pending note. `opened` says the full note was opened; a tainted one needs it. */
export function acceptMemoryNote(
  id: string,
  expectedVersion: number,
  opened: boolean,
  csrf: string | null,
): Promise<MemoryChange> {
  return request(
    memoryPath(id, "accept"),
    csrf,
    memoryChangeSchema,
    jsonPost({ expectedVersion, opened }),
  );
}

export function dropMemoryNote(
  id: string,
  expectedVersion: number,
  csrf: string | null,
): Promise<MemoryChange> {
  return request(memoryPath(id, "drop"), csrf, memoryChangeSchema, jsonPost({ expectedVersion }));
}

export function renewMemoryNote(
  id: string,
  expectedVersion: number,
  csrf: string | null,
): Promise<MemoryChange> {
  return request(memoryPath(id, "renew"), csrf, memoryChangeSchema, jsonPost({ expectedVersion }));
}

export function undoMemoryChange(
  id: string,
  token: string,
  csrf: string | null,
): Promise<MemoryNote> {
  return request(memoryPath(id, "undo"), csrf, memoryNoteSchema, jsonPost({ token }));
}
