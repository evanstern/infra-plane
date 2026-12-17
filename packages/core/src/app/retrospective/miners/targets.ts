// What an audit row or a plan acts on, as one comparable string (`vm:900`, `stack:host/stack`,
// `host:name`). Shared by the miners that group by target. Pure; nothing here reads a store.
import type { AuditEntry } from "../../../domain/audit.js";
import type { PlanRecord } from "../../../domain/plan.js";

const keyOf = (src: {
  readonly vmid?: unknown;
  readonly host?: unknown;
  readonly stack?: unknown;
}): string | null => {
  const { vmid, host, stack } = src;
  if (typeof vmid === "number" && vmid > 0) return `vm:${vmid}`;
  if (typeof host !== "string" || host === "") return null;
  return typeof stack === "string" && stack !== "" ? `stack:${host}/${stack}` : `host:${host}`;
};

/** The target of an audit row: its VM id, else its host and stack; null when it names none. */
export const auditTargetOf = (r: AuditEntry): string | null =>
  keyOf({ vmid: r.vmid ?? r.target?.vmid, host: r.target?.host, stack: r.target?.stack });

/** The target of a plan: its VM id, else the host and stack of its target; null when none. */
export const planTargetOf = (plan: PlanRecord): string | null => {
  const t = plan.target as { host?: unknown; stack?: unknown };
  return keyOf({ vmid: plan.vmid, host: t.host, stack: t.stack });
};
