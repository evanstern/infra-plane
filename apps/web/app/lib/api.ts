// Browser-side client for the agent-key endpoints. Response shapes follow the server contract.
import { type ErrorCode, errorEnvelopeSchema } from "@infra-plane/contracts";

export interface AgentKey {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface CreatedAgentKey {
  key: AgentKey;
  secret: string;
}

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

export async function request<T>(
  path: string,
  csrf: string | null,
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
  return (await response.json()) as T;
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
  const body = await request<{ keys: AgentKey[] }>("/api/agent-keys", null);
  return body.keys;
}

export function createAgentKey(name: string, csrf: string | null): Promise<CreatedAgentKey> {
  return request<CreatedAgentKey>("/api/agent-keys", csrf, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name }),
  });
}

export async function revokeAgentKey(id: string, csrf: string | null): Promise<void> {
  await request<unknown>(`/api/agent-keys/${encodeURIComponent(id)}/revoke`, csrf, {
    method: "POST",
  });
}

export interface InventoryNode {
  id: string;
  name: string;
  status: "online" | "offline" | "unknown";
}

export interface InventoryVm {
  node: string;
  vmid: number;
  name: string;
  status: "running" | "stopped" | "paused" | "unknown";
  lock: string | null;
  cpu: { used: number; count: number };
  memory: { used: number; max: number };
  disk: { used: number | null; max: number };
  uptimeSec: number;
  observedAt: string;
}

export interface Inventory {
  nodes: InventoryNode[];
  vms: InventoryVm[];
  confirmedAt: string | null;
  stale: boolean;
}

export function getInventory(): Promise<Inventory> {
  return request<Inventory>("/api/inventory", null);
}

// ---- Plans, snapshots, audit ----

export interface Actor {
  kind: string;
  subject?: string;
  issuer?: string;
  keyId?: string;
}

export function actorLabel(actor: Actor | null | undefined): string {
  if (!actor) return "unknown";
  if (actor.kind === "agent") return `agent ${actor.keyId ?? ""}`.trim();
  return `${actor.kind} ${actor.subject ?? ""}`.trim();
}

export type PlanStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "expired"
  | "invalid"
  | "applying"
  | "applied";
export type PlanOutcome = "succeeded" | "failed" | "unknown";
export type PlanAction =
  | "vm.start"
  | "vm.shutdown"
  | "vm.reboot"
  | "snapshot.create"
  | "snapshot.rollback";

export const PLAN_STATUSES: readonly PlanStatus[] = [
  "pending",
  "approved",
  "applying",
  "applied",
  "rejected",
  "expired",
  "invalid",
];

export interface PlanStep {
  index: number;
  kind: PlanAction;
  params: Record<string, unknown>;
  status: string;
  taskRef: string | null;
  startedAt: string | null;
  endedAt: string | null;
  message: string | null;
}

export interface Plan {
  id: string;
  version: number;
  createdAt: string;
  action: PlanAction;
  target: { adapter: string; node: string; vmid: number; name: string };
  vmid: number;
  params: Record<string, unknown>;
  requestedBy: Actor;
  fingerprint: {
    status: string;
    node: string;
    name: string;
    lock: string | null;
    configDigest: string | null;
    targetCounter: number;
    snapshotPresent: boolean | null;
  };
  steps: PlanStep[];
  destructive: boolean;
  status: PlanStatus;
  expiresAt: string;
  updatedAt: string;
  approvalId: string | null;
  outcome: PlanOutcome | null;
  outcomeMessage: string | null;
  expectedResult?: string;
}

export interface Approval {
  decision: "approve" | "reject";
  operator: { subject: string; issuer: string; displayName: string };
  planVersion: number;
  decidedAt: string;
}

export interface AuditEntry {
  id: string;
  seq: number;
  at: string;
  actor: Actor;
  actorKey: string;
  surface: string;
  tool: string;
  target: Record<string, unknown> | null;
  args: unknown;
  planId: string | null;
  outcome: string;
  reason: string | null;
  hash: string;
}

export interface PlanDetail extends Plan {
  approval: Approval | null;
  trail: AuditEntry[];
}

export interface Snapshot {
  name: string;
  takenAt: string | null;
  description: string;
  includesMemory: boolean;
  parent: string | null;
}

export interface SnapshotList {
  vm: { vmid: number; node: string; name: string };
  snapshots: Snapshot[];
}

export const planPath = (id: string): string => `/plans/${encodeURIComponent(id)}`;

export function createPlan(
  action: PlanAction,
  vmid: number,
  params: Record<string, unknown>,
  csrf: string | null,
): Promise<Plan> {
  return request<Plan>("/api/plans", csrf, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, vmid, params }),
  });
}

export function getPlan(id: string): Promise<PlanDetail> {
  return request<PlanDetail>(`/api/plans/${encodeURIComponent(id)}`, null);
}

export function decidePlan(
  id: string,
  decision: "approve" | "reject",
  planVersion: number,
  csrf: string | null,
): Promise<Plan> {
  return request<Plan>(`/api/plans/${encodeURIComponent(id)}/${decision}`, csrf, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ planVersion }),
  });
}

export function applyPlan(id: string, csrf: string | null): Promise<Plan> {
  return request<Plan>(`/api/plans/${encodeURIComponent(id)}/apply`, csrf, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({}),
  });
}

export function listPlans(filter: {
  status?: string;
  vmid?: string;
  cursor?: string | null;
}): Promise<{ plans: Plan[]; nextCursor: string | null }> {
  const q = new URLSearchParams();
  if (filter.status) q.set("status", filter.status);
  if (filter.vmid) q.set("vmid", filter.vmid);
  if (filter.cursor) q.set("cursor", filter.cursor);
  return request(`/api/plans?${q.toString()}`, null);
}

export function getSnapshots(vmid: number | string): Promise<SnapshotList> {
  return request<SnapshotList>(`/api/vms/${encodeURIComponent(String(vmid))}/snapshots`, null);
}

export interface AuditFilter {
  from?: string;
  to?: string;
  actor?: string;
  vmid?: string;
  outcome?: string;
  cursor?: string | null;
}

export function listAudit(
  filter: AuditFilter,
): Promise<{ entries: AuditEntry[]; nextCursor: string | null }> {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(filter)) if (v) q.set(k, v);
  return request(`/api/audit?${q.toString()}`, null);
}

export type VerifyResult =
  | { intact: true }
  | { intact: false; firstBrokenSeq: number; reason: string };

export function verifyAudit(csrf: string | null): Promise<VerifyResult> {
  return request<VerifyResult>("/api/audit/verify", csrf, { method: "POST" });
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
