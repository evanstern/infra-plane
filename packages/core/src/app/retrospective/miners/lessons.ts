// The lessons miner (spec 182). When the same operation keeps resolving the same alert, the weekly
// retrospective proposes writing it down as a lesson. A fix is an alert group that closed within
// `lessonFixWindowMin` minutes after a succeeded change (a tool call of kind change, or an applied
// plan) on the group's own entity. A resolution is found through the `alerts.intake` audit row that
// names the group; a group closed by staleness has no such row and is not mined. The pattern key
// hashes the alert rule and the operation with its target kind, never an instance value or an id.
// Accepting opens the lesson capture prefilled (spec 182 D4); this miner never writes anything.
import { createHash } from "node:crypto";
import type { AuditEntry } from "../../../domain/audit.js";
import type { PlanRecord } from "../../../domain/plan.js";
import type { AlertGroupRecord, AlertRecord } from "../../alerts/types.js";
import type { EvidenceRef, Finding, MinerContext, RetrospectiveMiner } from "../types.js";
import { anyTainted, refOf } from "./turns.js";

export const LESSONS_ID = "lessons";

const MIN_MS = 60_000;
const EVIDENCE_MAX = 20;
const TARGETS_MAX = 10;

/** Tools that are bookkeeping, not a change to a target. */
const NOT_OPERATIONS = new Set(["plan_change", "approve", "reject", "apply_change.intent"]);

interface Target {
  readonly key: string;
  readonly kind: "vm" | "stack" | "host";
}

const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

const targetOf = (r: AuditEntry): Target | null => {
  const vmid = r.vmid ?? r.target?.vmid;
  if (typeof vmid === "number" && Number.isInteger(vmid) && vmid > 0) {
    return { key: `vm:${vmid}`, kind: "vm" };
  }
  const host = str(r.target?.host);
  if (host === null) return null;
  const stack = str(r.target?.stack);
  return stack === null
    ? { key: `host:${host}`, kind: "host" }
    : { key: `stack:${host}/${stack}`, kind: "stack" };
};

interface Op {
  readonly row: AuditEntry;
  readonly target: Target;
  readonly operation: string;
  readonly at: number;
}

interface Fix {
  readonly rule: string;
  readonly op: Op;
  readonly resolution: AuditEntry;
  readonly entity: string;
  readonly minutes: number;
  readonly closedAt: number;
}

const hashOf = (rule: string, operation: string, kind: string): string =>
  createHash("sha256").update([rule, operation, kind].join("\u0000")).digest("hex").slice(0, 16);

const median = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  const m =
    s.length % 2 === 1 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
  return Math.round(m * 10) / 10;
};

export const lessonsMiner: RetrospectiveMiner = {
  id: LESSONS_ID,
  describe:
    "Proposes a lesson when the same operation keeps resolving the same alert; accepting opens the lesson review prefilled.",

  async mine(window, ctx): Promise<readonly Finding[]> {
    const fixWindow = (ctx.lessonFixWindowMin ?? 60) * MIN_MS;
    const minRepeats = ctx.lessonMinRepeats ?? 3;

    // Operations: succeeded changes with a target.
    const ops: Op[] = [];
    for (const r of window.rows) {
      if (r.kind !== "change" || r.outcome !== "succeeded") continue;
      if (NOT_OPERATIONS.has(r.tool) || r.tool.startsWith("alerts.")) continue;
      if (r.tool.startsWith("retrospective.")) continue;
      const target = targetOf(r);
      if (target === null) continue;
      let operation = r.tool;
      if (r.tool === "apply_change.outcome") {
        const plan = r.planId === null ? null : await ctx.records.get<PlanRecord>("plan", r.planId);
        operation = `apply_change:${plan?.action ?? "unknown"}`;
      }
      ops.push({ row: r, target, operation, at: r.at.getTime() });
    }

    // Resolutions: intake rows naming a group that has since closed.
    const rowsByGroup = new Map<string, AuditEntry[]>();
    for (const r of window.rows) {
      if (r.tool !== "alerts.intake" || r.outcome !== "succeeded") continue;
      const ids = (r.args as { groupIds?: unknown } | null)?.groupIds;
      if (!Array.isArray(ids)) continue;
      for (const id of ids) {
        if (typeof id !== "string") continue;
        const list = rowsByGroup.get(id);
        if (list) list.push(r);
        else rowsByGroup.set(id, [r]);
      }
    }

    const fixes = new Map<string, Fix[]>();
    for (const [groupId, rows] of rowsByGroup) {
      const group = await ctx.records.get<AlertGroupRecord>("alert-group", groupId);
      if (!group || group.state !== "closed" || group.closedAt === null || group.entity === null) {
        continue;
      }
      const closedAt = Date.parse(group.closedAt);
      const openedAt = Date.parse(group.openedAt);
      const first = group.memberAlerts[0];
      const alert = first === undefined ? null : await ctx.records.get<AlertRecord>("alert", first);
      if (!alert) continue;
      const resolution = [...rows].sort(
        (a, b) => Math.abs(a.at.getTime() - closedAt) - Math.abs(b.at.getTime() - closedAt),
      )[0] as AuditEntry;
      let op: Op | undefined;
      for (const o of ops) {
        if (o.target.key !== group.entity) continue;
        if (o.at < openedAt || o.at > closedAt || closedAt - o.at > fixWindow) continue;
        if (op === undefined || o.at > op.at) op = o;
      }
      if (!op) continue;
      const key = hashOf(alert.name, op.operation, op.target.kind);
      const list = fixes.get(key) ?? [];
      list.push({
        rule: alert.name,
        op,
        resolution,
        entity: group.entity,
        minutes: (closedAt - op.at) / MIN_MS,
        closedAt,
      });
      fixes.set(key, list);
    }

    const out: Finding[] = [];
    for (const [key, list] of fixes) {
      if (list.length < minRepeats) continue;
      const head = list[0] as Fix;
      const kind = head.op.target.kind;
      const rows = new Map<number, AuditEntry>();
      for (const f of list) {
        rows.set(f.op.row.seq, f.op.row);
        rows.set(f.resolution.seq, f.resolution);
      }
      const evidence: EvidenceRef[] = [...rows.values()]
        .sort((a, b) => b.seq - a.seq)
        .slice(0, EVIDENCE_MAX)
        .map(refOf);
      const turnIds = [
        ...new Set([...rows.values()].flatMap((r) => (r.turnId === undefined ? [] : [r.turnId]))),
      ];
      const med = median(list.map((f) => f.minutes));
      const times = list.map((f) => f.closedAt).sort((a, b) => a - b);
      const targets = [...new Set(list.map((f) => f.entity))].sort().slice(0, TARGETS_MAX);
      const sentence = `When ${head.rule} fires on ${kind}, ${head.op.operation} resolved it ${list.length} times (median ${med} min).`;
      out.push({
        kind: "lesson",
        key,
        evidence,
        tainted: await anyTainted(turnIds, ctx),
        facts: {
          alertRule: head.rule,
          operation: head.op.operation,
          targetKind: kind,
          repeats: list.length,
          targets,
          medianMinutes: med,
          firstSeen: new Date(times[0] as number).toISOString(),
          lastSeen: new Date(times[times.length - 1] as number).toISOString(),
        },
        proposal: {
          title: `Write down that ${head.op.operation} resolves ${head.rule} on a ${kind}`,
          body: `${sentence} Accepting opens the lesson review, prefilled. Nothing is written until you confirm it there.`,
          action: {
            kind: "lesson-draft",
            title: `${head.rule} on a ${kind}: ${head.op.operation} resolves it`.slice(0, 200),
            body: sentence,
            tags: ["retrospective", "alert-fix"],
            citations: evidence.map((e) => e.seq),
          },
        },
      });
    }
    return out.sort((a, b) => a.key.localeCompare(b.key));
  },
};
