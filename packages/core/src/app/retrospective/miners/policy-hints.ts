// The policy-hints miner (spec 184). Two kinds of hint, neither ever applied:
//  - a request denied again and again (a missing permit), from `authz.denied` rows and the
//    `authz.would_deny` rows of log-only policies (ADR-0133);
//  - a reversible plan approved unchanged every time and applied successfully (a candidate for
//    agent autonomy, TASK-78), from `approve` / `reject` rows and the plan and approval records.
// A denial that names policy ids was decided by a forbid (Cedar lists only forbids as the reason of
// a deny), so it is reported as blocked and never gets a permit suggestion. The Cedar snippet is
// built in policy-snippet.ts and validated against the schema before it is filed. Accepting only
// marks the hint noted; this miner and its action have no path to a policy write.
import { createHash } from "node:crypto";
import { type AuditEntry, actorKeyOf } from "../../../domain/audit.js";
import type { PlanRecord } from "../../../domain/plan.js";
import { RISKY_ACTIONS } from "../../../domain/risk.js";
import type { ApprovalRecord } from "../../gate.js";
import type {
  EvidenceRef,
  Finding,
  MinerContext,
  ProposalAction,
  RetrospectiveMiner,
} from "../types.js";
import { autonomyExample, type PermitSpec, permitSnippet } from "./policy-snippet.js";
import { anyTainted, refOf } from "./turns.js";

export const POLICY_HINTS_ID = "policy-hints";

const EVIDENCE_MAX = 20;
const APPROVERS_MAX = 10;
const MIN_MS = 60_000;

const median = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  const m =
    s.length % 2 === 1 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
  return Math.round(m * 10) / 10;
};

const hashOf = (...parts: readonly string[]): string =>
  createHash("sha256").update(parts.join("\u0000")).digest("hex").slice(0, 16);

const newestFirst = (rows: readonly AuditEntry[]): EvidenceRef[] =>
  [...rows]
    .sort((a, b) => b.seq - a.seq)
    .slice(0, EVIDENCE_MAX)
    .map(refOf);

const day = (r: AuditEntry): string => r.at.toISOString().slice(0, 10);

const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

/** The resource's parent group when its key names one: a stack or workload sits under its host. */
const parentOf = (resource: string): string | null => {
  const m = /^(?:stack|workload):([^/]+)\//.exec(resource);
  return m ? `host:${m[1]}` : null;
};

interface Denial {
  readonly row: AuditEntry;
  readonly principalType: "User" | "AgentKey";
  readonly principalId: string;
  readonly action: string;
  readonly resource: string;
  readonly policyIds: readonly string[];
  readonly logOnly: boolean;
}

const denialOf = (r: AuditEntry): Denial | null => {
  const wouldDeny = r.tool === "authz.would_deny";
  if (!wouldDeny && !(r.tool === "authz.denied" && r.authz?.decision === "deny")) return null;
  let principalType: Denial["principalType"];
  let principalId: string;
  if (r.actor.kind === "operator") {
    principalType = "User";
    principalId = r.actor.subject;
  } else if (r.actor.kind === "agent") {
    principalType = "AgentKey";
    principalId = r.actor.keyId;
  } else return null;
  const args = (r.args ?? {}) as { action?: unknown; resource?: unknown; policyIds?: unknown };
  const action = str(args.action);
  const resource = str(args.resource);
  if (action === null || resource === null) return null;
  const ids = Array.isArray(args.policyIds)
    ? args.policyIds.filter((x): x is string => typeof x === "string")
    : (r.authz?.policyIds ?? []);
  return {
    row: r,
    principalType,
    principalId,
    action,
    resource,
    policyIds: [...new Set(ids)].sort(),
    logOnly: wouldDeny,
  };
};

const deniedFindings = async (
  rows: readonly AuditEntry[],
  ctx: MinerContext,
): Promise<Finding[]> => {
  const min = ctx.hintDenyMin ?? 5;
  const denials = rows.flatMap((r) => {
    const d = denialOf(r);
    return d ? [d] : [];
  });
  // Resources that share a parent under one principal and action are grouped at the parent when
  // at least two distinct ids share it.
  const parents = new Map<string, Set<string>>();
  for (const d of denials) {
    const p = parentOf(d.resource);
    if (p === null) continue;
    const k = [d.principalType, d.principalId, d.action, p].join("\u0000");
    const set = parents.get(k) ?? new Set();
    set.add(d.resource);
    parents.set(k, set);
  }
  const groups = new Map<
    string,
    { head: Denial; scope: string; grouped: boolean; all: Denial[] }
  >();
  for (const d of denials) {
    const p = parentOf(d.resource);
    const k = p === null ? null : [d.principalType, d.principalId, d.action, p].join("\u0000");
    const grouped = k !== null && (parents.get(k)?.size ?? 0) >= 2;
    const scope = grouped && p !== null ? p : d.resource;
    const key = [d.principalType, d.principalId, d.action, scope, d.policyIds.join(",")].join(
      "\u0000",
    );
    const g = groups.get(key);
    if (g) g.all.push(d);
    else groups.set(key, { head: d, scope, grouped, all: [d] });
  }

  const out: Finding[] = [];
  for (const g of groups.values()) {
    if (g.all.length < min) continue;
    const days = new Set(g.all.map((d) => day(d.row))).size;
    if (days < 2) continue;
    const { head, scope } = g;
    const principal = `${head.principalType}::${head.principalId}`;
    const logOnly = g.all.some((d) => d.logOnly);
    const blocked = head.policyIds;
    const turnIds = [
      ...new Set(g.all.flatMap((d) => (d.row.turnId === undefined ? [] : [d.row.turnId]))),
    ];
    const spec: PermitSpec = {
      principalType: head.principalType,
      principalId: head.principalId,
      action: head.action,
      resource: scope,
    };
    const facts = {
      principal,
      action: head.action,
      resource: scope,
      grouped: g.grouped,
      count: g.all.length,
      days,
      policyIds: [...blocked],
      logOnly,
    };
    const sentence = `${principal} was denied ${head.action} on ${scope} ${g.all.length} times over ${days} days.`;
    let title: string;
    let action: ProposalAction;
    if (blocked.length > 0) {
      const ids = blocked.join(", ");
      title = `${principal} on ${scope}: blocked by forbid ${ids}`;
      action = {
        kind: "policy-hint",
        hint: "missing-permit",
        cedar: "",
        explanation: `${sentence} Every denial was decided by the forbid policy ${ids}${logOnly ? " (log-only, the call went ahead)" : ""}, which wins over any permit, so no permit is suggested. If the forbid is not meant to apply here, change or narrow that policy.`,
      };
    } else {
      const snippet = permitSnippet(spec);
      const valid = ctx.validatePolicy ? await ctx.validatePolicy(snippet) : false;
      title = `Missing permit? ${principal} denied ${head.action} on ${scope}`;
      action = {
        kind: "policy-hint",
        hint: "missing-permit",
        cedar: valid ? snippet : "",
        explanation: `${sentence} No policy permitted it. If that request is meant to work, a permit like the one below would allow it; read it, narrow it, and add it to your own policy file yourself. Nothing was applied.`,
      };
    }
    out.push({
      kind: "policy-hint",
      key: hashOf("missing-permit", principal, head.action, scope, blocked.join(",")),
      evidence: newestFirst(g.all.map((d) => d.row)),
      facts,
      tainted: await anyTainted(turnIds, ctx),
      proposal: { title, body: action.explanation, action },
    });
  }
  return out;
};

const targetKindOf = (plan: PlanRecord): string => {
  const k = (plan.target as { kind?: unknown }).kind;
  return typeof k === "string" ? k : "vm";
};

const approvalFindings = async (
  rows: readonly AuditEntry[],
  ctx: MinerContext,
): Promise<Finding[]> => {
  const min = ctx.hintApproveMin ?? 10;
  interface Hit {
    readonly row: AuditEntry;
    readonly delayMin: number;
  }
  const hits = new Map<string, { action: string; kind: string; list: Hit[] }>();
  const rejected = new Set<string>();
  const seen = new Set<string>();
  for (const r of rows) {
    if ((r.tool !== "approve" && r.tool !== "reject") || r.planId === null) continue;
    if (r.outcome !== "succeeded") continue;
    const plan = await ctx.records.get<PlanRecord>("plan", r.planId);
    if (!plan) continue;
    const kind = targetKindOf(plan);
    const key = `${plan.action}\u0000${kind}`;
    if (r.tool === "reject") {
      rejected.add(key);
      continue;
    }
    if (seen.has(plan.id)) continue;
    seen.add(plan.id);
    if (plan.destructive || RISKY_ACTIONS[plan.action] === true) continue;
    if (plan.outcome !== "succeeded") continue;
    const approval =
      plan.approvalId === null
        ? null
        : await ctx.records.get<ApprovalRecord>("approval", plan.approvalId);
    const approvedVersion =
      approval?.planVersion ?? (r.args as { planVersion?: unknown } | null)?.planVersion;
    // A plan is made at version 1 and only an approval moves it on; any other approved version
    // means the plan changed between proposal and approval.
    if (approvedVersion !== 1) continue;
    const decidedAt = approval ? Date.parse(approval.decidedAt) : r.at.getTime();
    const g = hits.get(key) ?? { action: plan.action, kind, list: [] };
    g.list.push({ row: r, delayMin: (decidedAt - plan.createdAt.getTime()) / MIN_MS });
    hits.set(key, g);
  }

  const out: Finding[] = [];
  for (const [key, g] of hits) {
    if (rejected.has(key) || g.list.length < min) continue;
    const approvers = [...new Set(g.list.map((h) => actorKeyOf(h.row.actor)))]
      .sort()
      .slice(0, APPROVERS_MAX);
    const delay = median(g.list.map((h) => h.delayMin));
    const turnIds = [
      ...new Set(g.list.flatMap((h) => (h.row.turnId === undefined ? [] : [h.row.turnId]))),
    ];
    const sentence = `${g.action} on a ${g.kind} was approved unchanged and applied successfully ${g.list.length} times with no rejection (median approval delay ${delay} min).`;
    const cedar = autonomyExample(g.action);
    const valid = ctx.validatePolicy ? await ctx.validatePolicy(cedar) : false;
    const action: ProposalAction = {
      kind: "policy-hint",
      hint: "autonomy-candidate",
      cedar: valid ? cedar : "",
      explanation: `${sentence} Agent autonomy for reversible plans does not exist yet (TASK-78); this is only a note that this plan may be a candidate when it does. Nothing was applied.`,
    };
    out.push({
      kind: "policy-hint",
      key: hashOf("autonomy-candidate", g.action, g.kind),
      evidence: newestFirst(g.list.map((h) => h.row)),
      facts: {
        action: g.action,
        targetKind: g.kind,
        count: g.list.length,
        approvers,
        medianApprovalDelayMin: delay,
      },
      tainted: await anyTainted(turnIds, ctx),
      proposal: {
        title: `Candidate for agent autonomy (TASK-78): ${g.action} on a ${g.kind}`,
        body: action.explanation,
        action,
      },
    });
  }
  return out;
};

export const policyHintsMiner: RetrospectiveMiner = {
  id: POLICY_HINTS_ID,
  describe:
    "Suggests a permit for a request denied again and again, and notes a reversible plan approved unchanged every time; a hint is never applied.",

  async mine(window, ctx): Promise<readonly Finding[]> {
    const found = [
      ...(await deniedFindings(window.rows, ctx)),
      ...(await approvalFindings(window.rows, ctx)),
    ];
    return found.sort((a, b) => a.key.localeCompare(b.key));
  },
};
