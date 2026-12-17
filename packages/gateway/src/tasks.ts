// Task handles bound to the caller (spec 175 D6). The Tasks extension lets an upstream hand back a
// durable handle (`resultType: "task"`, `taskId`); `tasks/get` and `tasks/update` then take it. The
// handle is the only proof of ownership the upstream sees, so the gateway records which caller was
// given which handle and refuses any other caller. The handle itself passes through unchanged and is
// never stored: the record keeps its SHA-256.
import { createHash } from "node:crypto";
import type { GatewayStoredRecord, GatewayStorePort } from "./ports/store.js";
import { isStoreError } from "./ports/store.js";

/** How long a handle stays bound when the result names no TTL. */
export const TASK_BINDING_TTL_MS = 24 * 60 * 60 * 1000;

interface TaskBindingRecord extends GatewayStoredRecord {
  readonly upstream: string;
  readonly callerKey: string;
  readonly handleSha256: string;
  readonly expiresAt: string;
}

export interface TaskBindings {
  /** Binds `handle` of `upstream` to `callerKey` for `ttlMs` (default 24 h). */
  bind(upstream: string, callerKey: string, handle: string, ttlMs: number | null): Promise<void>;
  /** True when this caller was given this handle and the binding has not lapsed. */
  owns(upstream: string, callerKey: string, handle: string): Promise<boolean>;
}

const sha = (s: string): string => createHash("sha256").update(s).digest("hex");

export const createTaskBindings = (store: GatewayStorePort, clock: () => Date): TaskBindings => {
  const idOf = (upstream: string, callerKey: string, handle: string): string =>
    `gateway-task:${upstream}:${sha(handle).slice(0, 32)}:${sha(callerKey).slice(0, 16)}`;
  return {
    async bind(upstream, callerKey, handle, ttlMs) {
      const now = clock();
      const ttl =
        ttlMs !== null && Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : TASK_BINDING_TTL_MS;
      const id = idOf(upstream, callerKey, handle);
      const base = {
        id,
        createdAt: now,
        upstream,
        callerKey,
        handleSha256: sha(handle),
        expiresAt: new Date(now.getTime() + ttl).toISOString(),
      };
      try {
        await store.put<TaskBindingRecord>("gateway-task", { ...base, version: 1 });
      } catch (err) {
        if (!isStoreError(err, "Exists")) throw err;
        // The upstream handed the same handle to the same caller again: extend the binding.
        const prev = await store.get<TaskBindingRecord>("gateway-task", id);
        if (!prev) throw err;
        await store.compareAndSet<TaskBindingRecord>("gateway-task", id, prev.version, {
          ...base,
          createdAt: prev.createdAt,
          version: prev.version + 1,
        });
      }
    },
    async owns(upstream, callerKey, handle) {
      const rec = await store.get<TaskBindingRecord>(
        "gateway-task",
        idOf(upstream, callerKey, handle),
      );
      if (!rec) return false;
      return new Date(rec.expiresAt).getTime() > clock().getTime();
    },
  };
};
