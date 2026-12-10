// Browser-side client for the agent-key endpoints. Response shapes follow the server contract.
import {
  type ActorView,
  type AgentKeyView,
  type ApprovalView,
  type AuditEntryView,
  type AuditPage,
  agentKeyListSchema,
  auditPageSchema,
  type CreatedAgentKey,
  createdAgentKeySchema,
  type ErrorCode,
  errorEnvelopeSchema,
  type Inventory,
  type InventoryNode,
  type InventoryVm,
  inventorySchema,
  type PlanAction,
  type PlanDetailView,
  type PlanOutcome,
  type PlanPage,
  type PlanStatus,
  type PlanStepView,
  type PlanView,
  planDetailSchema,
  planPageSchema,
  planSchema,
  revokedAgentKeySchema,
  type SchemaOf,
  type SnapshotListView,
  type SnapshotView,
  snapshotListSchema,
  type VerifyResult,
  verifyResultSchema,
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
  ) {
    super(message);
  }
}

/**
 * Reads the error envelope from a non-2xx response. A body that is not an envelope (not JSON, or
 * another shape) gives a null code and a null message; the status line is then all there is.
 */
export async function readErrorEnvelope(
  response: Response,
): Promise<{ code: ErrorCode | null; message: string | null }> {
  try {
    const parsed = errorEnvelopeSchema.safeParse(await response.json());
    if (parsed.success) return { code: parsed.data.error.code, message: parsed.data.error.message };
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
    const { code, message } = await readErrorEnvelope(response);
    const detail = message === null ? "" : `: ${message}`;
    throw new ApiError(`Request failed (${response.status})${detail}`, response.status, code);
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

export function createAgentKey(name: string, csrf: string | null): Promise<CreatedAgentKey> {
  return request("/api/agent-keys", csrf, createdAgentKeySchema, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name }),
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

export const planPath = (id: string): string => `/plans/${encodeURIComponent(id)}`;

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

export function decidePlan(
  id: string,
  decision: "approve" | "reject",
  planVersion: number,
  csrf: string | null,
): Promise<Plan> {
  return request(`/api/plans/${encodeURIComponent(id)}/${decision}`, csrf, planSchema, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ planVersion }),
  });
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

/** Pins the locale and time zone, so a server render and a browser render format alike. */
export interface TimeFormat {
  locale: string;
  timeZone: string;
}

/** Local time in the browser's locale, unless a `TimeFormat` pins it (the gallery does). */
export function formatTime(value: string | null | undefined, format?: TimeFormat): string {
  if (!value) return "-";
  const date = new Date(value);
  return format
    ? date.toLocaleString(format.locale, { timeZone: format.timeZone })
    : date.toLocaleString();
}
