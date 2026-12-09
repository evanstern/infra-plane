// Browser-side client for the agent-key endpoints. Response shapes follow the server contract.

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

async function request<T>(path: string, csrf: string | null, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("accept", "application/json");
  if (init.method && init.method !== "GET") {
    headers.set("x-csrf-token", csrf ?? "");
  }
  const response = await fetch(path, { ...init, headers, credentials: "same-origin" });
  if (!response.ok) {
    let detail = "";
    try {
      const body = (await response.json()) as { error?: unknown; message?: unknown };
      const text = body.message ?? body.error;
      if (typeof text === "string") detail = `: ${text}`;
    } catch {
      // Body was not JSON; the status line is enough.
    }
    throw new Error(`Request failed (${response.status})${detail}`);
  }
  return (await response.json()) as T;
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
