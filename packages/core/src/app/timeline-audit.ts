// The audit event source (spec 043, research R3, R4): maps change entries of the audit log to
// timeline events. It asks the store only for the tools it maps ("any of"), never for reads.
// Summaries use the entry's redacted fields only: a tool name, a target and an allow-listed action.
import {
  type EntityKey,
  TIMELINE_SUMMARY_MAX,
  type TimelineKind,
  type TimelineOutcome,
} from "@infra-plane/contracts";
import type { AuditEntry } from "../domain/audit.js";
import { parseId } from "../domain/ids.js";
import { type PlanRecord, planTargetName } from "../domain/plan.js";
import { redact } from "../domain/redact.js";
import {
  compareNewestFirst,
  entityKeyOfVm,
  isBefore,
  parseEntityKey,
  type TimelineEvent,
} from "../domain/timeline.js";
import type { RecordStorePort } from "../ports/record-store.js";
import { scheduleAnchor } from "./inbox/kinds/schedule-failed.js";
import type { EventSource, SourceQuery, SourceResult } from "./timeline.js";
import type { PlanGroup } from "./timeline-plan-group.js";
import { planPhrase } from "./timeline-plan-words.js";

export const AUDIT_SOURCE_NAME = "audit";

/** Audit tool → kind (research R3); confirmed against the UI and MCP surfaces in deviations.md. */
const TOOL_KINDS = {
  plan_change: "plan.proposed",
  approve: "plan.approved",
  reject: "plan.rejected",
  "apply_change.outcome": "change.applied",
  "backups.record_proof": "restore-proof.recorded",
  "agent_key.create": "agent-key.created",
  "agent_key.revoke": "agent-key.revoked",
  // An agent's or operator's draft fix pull request (spec 117 D11); only the settled entry maps.
  forge_open_fix_pr: "fix-pr.opened",
  // Schedule writes (spec 047 D8): the API audits `schedule.<verb>`, the operation layer
  // `schedule_<verb>`. `run_now` is left out: the run itself is the schedule-runs event.
  "schedule.create": "schedule.change",
  "schedule.update": "schedule.change",
  "schedule.pause": "schedule.change",
  "schedule.resume": "schedule.change",
  "schedule.delete": "schedule.change",
  schedule_create: "schedule.change",
  schedule_update: "schedule.change",
  schedule_pause: "schedule.change",
  schedule_resume: "schedule.change",
  schedule_delete: "schedule.change",
  // One item per finished run of a runbook (spec 118 D9), linking to the run.
  "runbook.run.finished": "runbook.run",
} as const satisfies Record<string, TimelineKind>;

type MappedTool = keyof typeof TOOL_KINDS;

/** An applied change on a client mount is a `storage.remount` event, not a generic change. */
const MOUNT_APPLIED_KIND = "storage.remount" as const satisfies TimelineKind;

/** An applied change on a certificate renewal plan is a `cert.renewed` event (spec 111). */
const CERT_APPLIED_KIND = "cert.renewed" as const satisfies TimelineKind;

const KINDS = [
  ...new Set([...Object.values(TOOL_KINDS), MOUNT_APPLIED_KIND, CERT_APPLIED_KIND]),
] as TimelineKind[];

/** Outcomes the store is asked for; each tool then accepts only its own (see `outcomeOf`). */
const WANTED_OUTCOMES = ["succeeded", "failed", "unknown"] as const;

const PLAN_TOOLS: ReadonlySet<string> = new Set([
  "plan_change",
  "approve",
  "reject",
  "apply_change.outcome",
]);

const PAGE = 100;
const MAX_PAGES = 50;
const SUMMARY_MAX = TIMELINE_SUMMARY_MAX;
const PARAM_VALUE_MAX = 200;
const PARAM_KEYS_MAX = 20;

const oneLine = (s: string): string => {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length <= SUMMARY_MAX ? flat : `${flat.slice(0, SUMMARY_MAX - 1)}…`;
};

const asRecord = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

const isoOf = (v: Date | string): string => (v instanceof Date ? v : new Date(v)).toISOString();

const vmidOf = (entry: AuditEntry): number | null => {
  const v = entry.target?.vmid;
  return typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null;
};

/**
 * The entity of a workload plan target (spec 044): the stack when the target names it (the plan
 * record's target does, and so do the proposal and outcome entries), else the workload.
 */
const workloadEntityOf = (entry: AuditEntry): EntityKey | null => {
  const host = str(entry.target?.host);
  if (host === null || host.includes("/")) return null;
  const stack = str(entry.target?.stack);
  if (stack !== null) return parseEntityKey(`stack:${host}/${stack}`);
  const id = str(entry.target?.workloadId);
  return id === null ? null : parseEntityKey(`workload:${host}/${id}`);
};

/** The entity of a mount plan target (spec 060): the share it mounts. */
const mountEntityOf = (entry: AuditEntry): EntityKey | null => {
  if (entry.target?.kind !== "mount") return null;
  const share = str(entry.target.share);
  return share === null ? null : parseEntityKey(`share:${share}`);
};

/** The entity of a plan that targets a context engine (`engine:<name>`; plans on engines come with TASK-141). */
const engineEntityOf = (entry: AuditEntry): EntityKey | null => {
  const target = str(entry.target?.entity);
  return target?.startsWith("engine:") ? parseEntityKey(target) : null;
};

/** One parameter value as searchable text; null for a value with nothing to match. */
const paramText = (v: unknown): string | null => {
  let t: string | null = null;
  if (typeof v === "string") t = v;
  else if (typeof v === "number" || typeof v === "boolean") t = String(v);
  else if (Array.isArray(v)) {
    t = v
      .map((x) => (typeof x === "string" || typeof x === "number" ? String(x) : JSON.stringify(x)))
      .join(", ");
  } else if (v !== null && typeof v === "object") t = JSON.stringify(v);
  t = t?.replace(/\s+/g, " ").trim() ?? null;
  if (t === null || t === "") return null;
  return t.length <= PARAM_VALUE_MAX ? t : `${t.slice(0, PARAM_VALUE_MAX - 1)}…`;
};

/** A flat string record of parameters, redacted as audit args are; undefined when empty. */
const flatParams = (
  ...sources: readonly (Readonly<Record<string, unknown>> | null | undefined)[]
): Record<string, string> | undefined => {
  const out: Record<string, string> = {};
  for (const src of sources) {
    if (!src) continue;
    const safe = asRecord(redact(src));
    for (const [k, v] of Object.entries(safe)) {
      if (Object.keys(out).length >= PARAM_KEYS_MAX) break;
      const t = paramText(v);
      if (t !== null) out[k] = t;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
};

/** The plan's action: its record's, else the one the proposal entry carries. */
const actionOf = (entry: AuditEntry, plan: PlanRecord | null): string | null =>
  plan?.action ?? str(asRecord(entry.args).action);

/** The plan's parameters: its record's, else the proposal entry's (already redacted). */
const planParamsOf = (entry: AuditEntry, plan: PlanRecord | null): Record<string, unknown> =>
  plan ? { ...plan.params } : asRecord(asRecord(entry.args).params);

/** `snapshot "pre-upgrade"` for a plan entry, or null when the action is unknown. */
const phraseOf = (entry: AuditEntry, plan: PlanRecord | null): string | null =>
  planPhrase(actionOf(entry, plan), {
    params: planParamsOf(entry, plan),
    stepParams: plan?.steps[0]?.params,
    target: plan ? { ...plan.target } : entry.target,
  });

const eventId = (recordId: string): string => `audit:${parseId(recordId)?.uuid ?? recordId}`;

const planLink = (planId: string | null): string | null =>
  planId ? `/plans/${encodeURIComponent(planId)}` : null;

/** The outcome an entry must have to map, and the event outcome it gives; null: do not map. */
const outcomeOf = (tool: MappedTool, entry: AuditEntry): TimelineOutcome | null | false => {
  if (tool === "apply_change.outcome") {
    if (entry.outcome === "succeeded") return "ok";
    if (entry.outcome === "failed") return "failed";
    if (entry.outcome === "unknown") return "unknown";
    return false;
  }
  return entry.outcome === "succeeded" ? null : false;
};

const SCHEDULE_VERBS: Readonly<Record<string, string>> = {
  create: "Created",
  update: "Changed",
  pause: "Paused",
  resume: "Resumed",
  delete: "Deleted",
};

/** The verb of a schedule write tool: `schedule.pause` and `schedule_pause` both give `pause`. */
const scheduleVerbOf = (tool: string): string | null => {
  const m = /^schedule[._](create|update|pause|resume|delete)$/.exec(tool);
  return m?.[1] ?? null;
};

/**
 * `Proposed snapshot "pre-upgrade" of demo-web`. Without a known action the old wording stays:
 * `Proposed a change to <name>` (only the proposal had one).
 */
const planSummary = (
  verb: string,
  prep: "of" | "on",
  phrase: string | null,
  name: string | null,
  fallbackA: string,
  fallbackB: string,
): string => {
  if (phrase === null) return `${verb} ${fallbackA} ${name ?? fallbackB}`.replace(/\s+/g, " ");
  if (name !== null && phrase.includes(`"${name}"`)) return `${verb} ${phrase}`;
  return `${verb} ${phrase} ${prep} ${name ?? "a VM"}`;
};

/** The searchable parameters of the entry: a plan's (with its action), else the entry's own args. */
const paramsOfEntry = (
  tool: MappedTool,
  entry: AuditEntry,
  plan: PlanRecord | null,
): Record<string, string> | undefined => {
  if (tool === "plan_change" || tool === "approve" || tool === "reject") {
    const action = actionOf(entry, plan);
    return flatParams(action ? { action } : null, planParamsOf(entry, plan));
  }
  if (tool === "apply_change.outcome") {
    const action = actionOf(entry, plan);
    return flatParams(action ? { action } : null, plan ? planParamsOf(entry, plan) : null);
  }
  if (tool === "agent_key.revoke") return flatParams({ agentKeyId: entry.target?.agentKeyId });
  return flatParams(asRecord(entry.args));
};

const withParams = (p: Record<string, string> | undefined): { params?: Record<string, string> } =>
  p ? { params: p } : {};

const mapEntry = (entry: AuditEntry, plan: PlanRecord | null = null): TimelineEvent | null => {
  if (!(entry.tool in TOOL_KINDS)) return null;
  const tool = entry.tool as MappedTool;
  const outcome = outcomeOf(tool, entry);
  if (outcome === false) return null;

  const vmid = vmidOf(entry);
  const vmKey: EntityKey | null = vmid === null ? null : entityKeyOfVm(vmid);
  const workloadKey = workloadEntityOf(entry);
  const mountKey = mountEntityOf(entry);
  const name =
    str(entry.target?.name) ??
    str(entry.target?.workloadName) ??
    (plan ? str(planTargetName(plan.target)) : null) ??
    vmKey ??
    str(entry.target?.workloadId) ??
    null;
  let entity: EntityKey | null = mountKey ?? workloadKey ?? vmKey ?? engineEntityOf(entry);
  let kind: TimelineKind = TOOL_KINDS[tool];
  let link: string | null = planLink(entry.planId);
  let summary: string;

  if (tool === "forge_open_fix_pr") {
    const url = str(entry.target?.prUrl);
    if (url === null) return null; // the intent entry has no pull request yet
    const args = asRecord(entry.args);
    const ids = Array.isArray(args.contextIds) ? args.contextIds : [];
    const ctxEntity =
      ids.map((i) => (typeof i === "string" ? parseEntityKey(i) : null)).find((k) => k !== null) ??
      null;
    return {
      id: eventId(entry.id),
      at: isoOf(entry.at),
      kind: "fix-pr.opened",
      actor: entry.actor,
      via: (entry as { via?: unknown }).via === "assistant" ? "assistant" : null,
      summary: oneLine(
        `Pull request opened in ${str(entry.target?.repo) ?? "a repository"}: ${str(args.title) ?? "a fix"}`,
      ),
      entity: ctxEntity,
      outcome: null,
      link: url,
      source: AUDIT_SOURCE_NAME,
      ...withParams(flatParams(args)),
    };
  }

  if (tool === "runbook.run.finished") {
    const title = str(asRecord(entry.args).runbookTitle);
    const runId = str(entry.target?.runId);
    const runbookId = str(entry.target?.runbookId);
    const ent = str(entry.target?.entity);
    return {
      id: eventId(entry.id),
      at: isoOf(entry.at),
      kind: "runbook.run",
      actor: entry.actor,
      via: (entry as { via?: unknown }).via === "assistant" ? "assistant" : null,
      summary: oneLine(`Finished a run of ${title ? `runbook ${title}` : "a runbook"}`),
      entity: ent === null ? null : parseEntityKey(ent),
      outcome: "ok",
      link:
        runId && runbookId
          ? `/agents/runbooks/${encodeURIComponent(runbookId)}?run=${encodeURIComponent(runId)}`
          : null,
      source: AUDIT_SOURCE_NAME,
      ...withParams(flatParams({ runbookTitle: title, runId, runbookId })),
    };
  }

  const verb = scheduleVerbOf(tool);
  if (verb !== null) {
    const title = str(asRecord(entry.args).title);
    const id = str(entry.target?.scheduleId);
    return {
      id: eventId(entry.id),
      at: isoOf(entry.at),
      kind: "schedule.change",
      actor: entry.actor,
      via: (entry as { via?: unknown }).via === "assistant" ? "assistant" : null,
      summary: oneLine(`${SCHEDULE_VERBS[verb]} ${title ? `schedule ${title}` : "a schedule"}`),
      entity: null,
      outcome: null,
      link: id && verb !== "delete" ? `/agents#${scheduleAnchor(id)}` : null,
      source: AUDIT_SOURCE_NAME,
      ...withParams(flatParams(asRecord(entry.args))),
    };
  }

  switch (tool) {
    case "plan_change": {
      const phrase = phraseOf(entry, plan);
      summary = planSummary("Proposed", "of", phrase, name, "a change to", "a VM");
      break;
    }
    case "approve": {
      const phrase = phraseOf(entry, plan);
      summary = phrase
        ? planSummary("Approved", "of", phrase, name, "", "")
        : name
          ? `Approved plan for ${name}`
          : "Approved a plan";
      break;
    }
    case "reject": {
      const phrase = phraseOf(entry, plan);
      summary = phrase
        ? planSummary("Rejected", "of", phrase, name, "", "")
        : name
          ? `Rejected plan for ${name}`
          : "Rejected a plan";
      break;
    }
    case "apply_change.outcome": {
      if (entry.target?.kind === "cert-renewal") {
        kind = CERT_APPLIED_KIND;
        summary = `Renewed certificate ${str(entry.target.name) ?? "a certificate"}: ${outcome}`;
      } else if (mountKey !== null) {
        kind = MOUNT_APPLIED_KIND;
        summary = `Remounted ${str(entry.target?.mountPoint) ?? "a mount"} on ${str(entry.target?.host) ?? "a host"}: ${outcome}`;
      } else {
        const phrase = phraseOf(entry, plan);
        summary = phrase
          ? `${planSummary("Applied", "on", phrase, name, "", "")}: ${outcome}`
          : `Applied change on ${name ?? "a VM"}: ${outcome}`;
      }
      break;
    }
    case "backups.record_proof": {
      const key = str(entry.target?.key);
      entity = key ? parseEntityKey(key) : null;
      link = entity ? `/backups/${encodeURIComponent(entity)}` : null;
      summary = `Recorded restore proof for ${entity ?? "a backup"}`;
      break;
    }
    case "agent_key.create": {
      const keyName = str(asRecord(entry.args).name);
      entity = null;
      link = "/agent-keys";
      summary = keyName ? `Created agent key ${keyName}` : "Created an agent key";
      break;
    }
    case "agent_key.revoke": {
      const id = str(entry.target?.agentKeyId);
      entity = null;
      link = "/agent-keys";
      summary = id ? `Revoked agent key ${id}` : "Revoked an agent key";
      break;
    }
    default:
      return null;
  }

  return {
    id: eventId(entry.id),
    at: isoOf(entry.at),
    kind,
    actor: entry.actor,
    via: (entry as { via?: unknown }).via === "assistant" ? "assistant" : null,
    summary: oneLine(summary),
    entity,
    outcome,
    link,
    source: AUDIT_SOURCE_NAME,
    ...(entry.planId !== null && PLAN_TOOLS.has(tool) ? { planId: entry.planId } : {}),
    ...withParams(paramsOfEntry(tool, entry, plan)),
  };
};

/** `Restore drill of demo-web` from `Proposed restore drill of demo-web` / `Applied …: ok`. */
const titleFromSummary = (summary: string): string => {
  const bare = summary
    .replace(/^(Proposed|Approved|Rejected|Applied)\s+/, "")
    .replace(/:\s*(ok|failed|unknown)$/, "");
  return bare === "" ? summary : `${bare.charAt(0).toUpperCase()}${bare.slice(1)}`;
};

export const createAuditEventSource = (store: RecordStorePort): EventSource => ({
  name: AUDIT_SOURCE_NAME,
  kinds: KINDS,

  /** Every plan event of the given plans, unfiltered, with each plan's title (spec 145). */
  async planGroups(planIds) {
    const out = new Map<string, PlanGroup>();
    if (planIds.length === 0) return out;
    const entries: AuditEntry[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await store.query<AuditEntry>(
        "audit",
        { where: { planId: [...planIds], tool: [...PLAN_TOOLS], outcome: WANTED_OUTCOMES } },
        { limit: PAGE, ...(cursor !== undefined ? { cursor } : {}) },
      );
      entries.push(...res.items);
      if (res.nextCursor === null) break;
      cursor = res.nextCursor;
    }
    const plans = new Map<string, PlanRecord | null>();
    const events = new Map<string, TimelineEvent[]>();
    for (const entry of entries) {
      const id = entry.planId;
      if (id === null) continue;
      if (!plans.has(id)) plans.set(id, await store.get<PlanRecord>("plan", id).catch(() => null));
      const e = mapEntry(entry, plans.get(id) ?? null);
      if (!e) continue;
      events.set(id, [...(events.get(id) ?? []), e]);
    }
    for (const [id, list] of events) {
      const oldest = [...list].sort(compareNewestFirst).pop();
      const title = plans.get(id)?.brief?.title ?? titleFromSummary(oldest?.summary ?? "A plan");
      out.set(id, { title, events: list });
    }
    return out;
  },

  async list(q: SourceQuery): Promise<SourceResult> {
    const tools = (Object.keys(TOOL_KINDS) as MappedTool[]).filter(
      (t) =>
        q.kinds === undefined ||
        q.kinds.includes(TOOL_KINDS[t]) ||
        (t === "apply_change.outcome" &&
          (q.kinds.includes(MOUNT_APPLIED_KIND) || q.kinds.includes(CERT_APPLIED_KIND))),
    );
    if (tools.length === 0) return { events: [] };

    // The cursor bound is inclusive (ties are broken on the id below); a window end may be earlier.
    const beforeAt = q.before ? new Date(q.before.at) : undefined;
    const to =
      beforeAt && q.to
        ? new Date(Math.min(beforeAt.getTime(), q.to.getTime()))
        : (beforeAt ?? q.to);
    const filter = {
      ...(q.from ? { from: q.from } : {}),
      ...(to ? { to } : {}),
      where: {
        tool: tools,
        outcome: WANTED_OUTCOMES,
        ...(q.actor !== undefined ? { actorKey: q.actor } : {}),
      },
    };

    // The store cannot match an entity or an outcome per tool, so a page can map to fewer events
    // than it holds: read pages until `limit` events are mapped or the entries run out.
    const events: TimelineEvent[] = [];
    // Plan records the entries refer to, read once each (spec 099 D1: action, name, parameters).
    const plans = new Map<string, PlanRecord | null>();
    const planOf = async (entry: AuditEntry): Promise<PlanRecord | null> => {
      const id = entry.planId;
      if (id === null || !PLAN_TOOLS.has(entry.tool)) return null;
      if (!plans.has(id)) {
        plans.set(id, await store.get<PlanRecord>("plan", id).catch(() => null));
      }
      return plans.get(id) ?? null;
    };
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES && events.length < q.limit; page++) {
      const res = await store.query<AuditEntry>("audit", filter, {
        limit: PAGE,
        ...(cursor !== undefined ? { cursor } : {}),
      });
      for (const entry of res.items) {
        const e = mapEntry(entry, await planOf(entry));
        if (!e) continue;
        if (q.kinds !== undefined && !q.kinds.includes(e.kind)) continue;
        if (q.entity !== undefined && e.entity !== q.entity) continue;
        if (q.before && !isBefore(e, q.before)) continue;
        events.push(e);
      }
      if (res.nextCursor === null) break;
      cursor = res.nextCursor;
    }
    return { events: events.slice(0, q.limit) };
  },
});
