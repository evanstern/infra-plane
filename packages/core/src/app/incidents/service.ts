// The incident service (spec 066, ADR-0045): incidents are records infra-plane owns. An operator
// declares one from an alert group or any Inbox item; every change is a new version written with
// compare-and-set and an event on the incident; an alert group that opens on one of its entities
// joins it (D4). Resolving an incident starts the postmortem draft (D9); filing writes it to the
// knowledge store through the port (D10).
//
// Only an operator changes an incident (FR-002, SC-004). The operations audit their own calls;
// the one change nobody asked for, an automatic join, writes its own audit entry.
import {
  type ActorView,
  type AlertSeverity,
  ENTITY_KEY_RE,
  type IncidentEvidenceRow,
  type IncidentList,
  type IncidentMemberRef,
  type IncidentMemberView,
  type IncidentSummary,
  type IncidentsQuery,
  type IncidentView,
  POSTMORTEM_SECTIONS,
  type PostmortemSectionId,
  type PostmortemView,
  postmortemUrnOf,
  type TimelineEventView,
} from "@infra-plane/contracts";
import { type Actor, type AuditEntry, actorKeyOf } from "../../domain/audit.js";
import { uuidv7 } from "../../domain/ids.js";
import { GateError } from "../../domain/plan.js";
import { redactSecrets } from "../../domain/redact.js";
import { parseEntityKey } from "../../domain/timeline.js";
import { isPortError } from "../../ports/errors.js";
import type { KnowledgeStorePort } from "../../ports/knowledge-store.js";
import type { LlmProviderPort } from "../../ports/llm-provider.js";
import type { PageResult, RecordStorePort, StoredRecord } from "../../ports/record-store.js";
import type { AlertGroupRecord, AlertRecord } from "../alerts/types.js";
import { alertGroupItemId } from "../alerts/types.js";
import type { AuditService } from "../audit-service.js";
import type { InboxService } from "../inbox/service.js";
import type { OperationRegistry } from "../operations/registry.js";
import { alertEvents } from "../timeline-alerts.js";
import {
  buildPostmortemSources,
  checkPostmortemBody,
  INCIDENT_DRAFT_DEADLINE_MS,
  INCIDENT_DRAFT_MAX_TOKENS,
  INCIDENT_DRAFT_SYSTEM_PROMPT,
  type IncidentAuditFact,
  incidentDraftUserPrompt,
  isChangeAuditTool,
  postmortemSectionViews,
  postmortemTemplate,
  readDraftReply,
} from "./postmortem.js";
import {
  DEFAULT_INCIDENT_SUGGEST_AFTER_MINUTES,
  type IncidentEventRecord,
  type IncidentMemberRecord,
  type IncidentRecord,
  incidentLink,
  type PostmortemDraftRecord,
} from "./types.js";

const PAGE = 100;
const MAX_PAGES = 50;
const STORE_DEADLINE_MS = 30_000;
const BODY_MAX = 20_000;
const SUMMARY_MAX = 160;

export const INCIDENTS_SOURCE_NAME = "incidents";

/** The part of a new alert group the incident service reads (D4). */
export interface OpenedGroup {
  readonly id: string;
  readonly entity: string | null;
}

export interface IncidentServiceOptions {
  readonly store: RecordStorePort;
  /** The operation registry; its effect classes tell a change from a read in the audit trail. */
  readonly operations: Pick<OperationRegistry, "get">;
  readonly clock: () => Date;
  /** Writes the audit entry of an automatic join; absent: none is written. */
  readonly audit?: Pick<AuditService, "record">;
  /** Resolves "declare from any Inbox item" (D2). */
  readonly inbox?: Pick<InboxService, "item">;
  /** The model that writes the draft; null or absent: the template (D9). */
  readonly llm?: LlmProviderPort | null;
  /** The knowledge store postmortems are filed in, read at the moment of filing (D10). */
  readonly knowledge?: () => KnowledgeStorePort | undefined;
  /** Shown when filing is unavailable and the store is not configured. */
  readonly knowledgeUnavailable?: string;
  /** The Inbox suggestion threshold (D3); carried here so surfaces read one place. */
  readonly suggestAfterMs?: number;
  readonly newId?: () => string;
  /** Overrides how a draft is started after a resolve; default: in the background. */
  readonly startDraft?: (incidentId: string) => void;
}

export interface MembersChange {
  readonly added: readonly IncidentMemberRef[];
  readonly removed: readonly IncidentMemberRef[];
}

export interface IncidentService {
  readonly suggestAfterMs: number;
  list(query?: IncidentsQuery): Promise<IncidentList>;
  /** Throws `incident.not_found`. */
  get(id: string): Promise<IncidentView>;
  /** Read-only: what a declaration from `from` would group (D2 preview). */
  describeSource(from: string): Promise<{
    readonly member: IncidentMemberRef;
    readonly entities: readonly string[];
    readonly label: string;
  }>;
  /** Operator only. Throws `incident.source_not_found`, `incident.invalid`. */
  declare(
    actor: Actor,
    input: {
      readonly title: string;
      readonly severity: AlertSeverity;
      readonly from: string;
      readonly entities?: readonly string[] | undefined;
    },
  ): Promise<IncidentView>;
  acknowledge(
    actor: Actor,
    id: string,
    input?: { readonly note?: string | undefined; readonly expectedVersion?: number | undefined },
  ): Promise<IncidentView>;
  addNote(
    actor: Actor,
    id: string,
    input: { readonly text: string; readonly expectedVersion?: number | undefined },
  ): Promise<{ view: IncidentView; noteId: string }>;
  removeNote(
    actor: Actor,
    id: string,
    input: { readonly noteId: string; readonly expectedVersion?: number | undefined },
  ): Promise<IncidentView>;
  setMembers(
    actor: Actor,
    id: string,
    input: {
      readonly add?: readonly IncidentMemberRef[] | undefined;
      readonly remove?: readonly IncidentMemberRef[] | undefined;
      readonly expectedVersion?: number | undefined;
    },
  ): Promise<{ view: IncidentView; change: MembersChange }>;
  linkPlan(
    actor: Actor,
    id: string,
    input: {
      readonly planId: string;
      readonly unlink?: boolean | undefined;
      readonly expectedVersion?: number | undefined;
    },
  ): Promise<IncidentView>;
  resolve(
    actor: Actor,
    id: string,
    input: { readonly resolution: string; readonly expectedVersion?: number | undefined },
  ): Promise<IncidentView>;
  reopen(
    actor: Actor,
    id: string,
    input?: { readonly expectedVersion?: number | undefined },
  ): Promise<IncidentView>;
  /** The inverse of declare: only while the incident has no notes and no plans. */
  remove(
    actor: Actor,
    id: string,
    input?: { readonly expectedVersion?: number | undefined },
  ): Promise<{ id: string }>;
  /** Null when the incident has no draft yet. Throws `incident.not_found`. */
  postmortem(id: string): Promise<PostmortemView | null>;
  editPostmortem(
    actor: Actor,
    id: string,
    input: {
      readonly sections: readonly { readonly id: PostmortemSectionId; readonly body: string }[];
      readonly expectedVersion?: number | undefined;
    },
  ): Promise<{
    view: PostmortemView;
    previous: readonly { id: PostmortemSectionId; body: string }[];
  }>;
  filePostmortem(
    actor: Actor,
    id: string,
    input?: { readonly confirmReplace?: boolean | undefined },
  ): Promise<PostmortemView>;
  /** The inverse of filing: deletes the record from the store and clears the URN. */
  unfilePostmortem(actor: Actor, id: string): Promise<PostmortemView>;
  /** The draft job (D9). Keeps an existing draft; throws `incident.bad_state` unless resolved. */
  draft(id: string): Promise<PostmortemView>;
  /** D4: a new alert group on an entity of an open or acknowledged incident joins it. */
  joinGroup(group: OpenedGroup): Promise<void>;
  /** Resolves when no draft is running (tests and shutdown). */
  idle(): Promise<void>;
}

const iso = (d: Date): string => d.toISOString();

const clip = (s: string): string => {
  const flat = redactSecrets(s).replace(/\s+/g, " ").trim();
  return flat.length <= SUMMARY_MAX ? flat : `${flat.slice(0, SUMMARY_MAX - 1)}…`;
};

const sameRef = (a: IncidentMemberRef, b: IncidentMemberRef): boolean =>
  a.kind === b.kind && a.id === b.id;

export const isLiveIncident = (i: IncidentRecord): boolean => !i.removed;
export const isActiveIncident = (i: IncidentRecord): boolean =>
  !i.removed && (i.status === "open" || i.status === "acknowledged");

/** Reads every incident record, tombstones left out. */
export const readIncidents = async (store: RecordStorePort): Promise<IncidentRecord[]> => {
  const out: IncidentRecord[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const res: PageResult<IncidentRecord> = await store.query<IncidentRecord>(
      "incident",
      {},
      { limit: PAGE, ...(cursor !== undefined ? { cursor } : {}) },
    );
    out.push(...res.items.filter(isLiveIncident));
    if (res.nextCursor === null) break;
    cursor = res.nextCursor;
  }
  return out;
};

/** The alert group ids that open or acknowledged incidents hold as members (D4, SPEC 6.2). */
export const incidentGroupIds = async (
  store: RecordStorePort | undefined,
): Promise<Set<string>> => {
  const out = new Set<string>();
  if (!store) return out;
  for (const i of await readIncidents(store)) {
    if (!isActiveIncident(i)) continue;
    for (const m of i.members) if (m.kind === "alert-group") out.add(m.id);
  }
  return out;
};

const eventSummary = (i: IncidentRecord, e: IncidentEventRecord): string => {
  const t = clip(i.title);
  switch (e.kind) {
    case "declared":
      return clip(`Incident declared: ${t} (${i.severity})`);
    case "acknowledged":
      return clip(`Incident acknowledged: ${t}`);
    case "note":
      return clip(`Incident ${t}: ${e.text ?? "note"}`);
    case "resolved":
      return clip(`Incident resolved: ${t}${e.text ? `. ${e.text}` : ""}`);
    case "reopened":
      return clip(`Incident reopened: ${t}`);
    case "postmortem-filed":
      return clip(`Postmortem filed for incident ${t}${e.text ? `: ${e.text}` : ""}`);
  }
};

/** The incident's own events as Timeline events (D8). Pure; shared by the Timeline source. */
export const incidentTimelineEvents = (i: IncidentRecord): TimelineEventView[] =>
  i.events.map((e) => ({
    id: `incident:${e.id}`,
    at: e.at,
    kind: "incident",
    actor: e.by,
    via: null,
    summary: eventSummary(i, e),
    entity: i.entities.map((x) => parseEntityKey(x)).find((x) => x !== null) ?? null,
    outcome: null,
    link: incidentLink(i.id),
    source: INCIDENTS_SOURCE_NAME,
    incident: { id: i.id, title: i.title, link: incidentLink(i.id) },
  }));

const guardOperator = (actor: Actor): void => {
  if (actor.kind !== "operator") {
    throw new GateError("not-operator", "only an operator can change an incident");
  }
};

const notFound = (): GateError =>
  new GateError("incident.not_found", "That incident was not found.");
const conflict = (): GateError =>
  new GateError("incident.conflict", "The incident changed; reload and try again.");

export const createIncidentService = (opts: IncidentServiceOptions): IncidentService => {
  const { store, clock, operations } = opts;
  const suggestAfterMs = opts.suggestAfterMs ?? DEFAULT_INCIDENT_SUGGEST_AFTER_MINUTES * 60_000;
  const newId = opts.newId ?? ((): string => uuidv7(clock()));

  // --- serial execution ----------------------------------------------------------------------
  let tail: Promise<unknown> = Promise.resolve();
  const serial = <R>(fn: () => Promise<R>): Promise<R> => {
    const run = tail.then(fn, fn);
    tail = run.catch(() => undefined);
    return run;
  };

  const drafts = new Set<Promise<unknown>>();
  const startDraft =
    opts.startDraft ??
    ((id: string): void => {
      const p: Promise<unknown> = draft(id)
        .catch(() => undefined)
        .finally(() => drafts.delete(p));
      drafts.add(p);
    });

  // --- records -------------------------------------------------------------------------------

  const load = async (id: string): Promise<IncidentRecord> => {
    const rec = await store.get<IncidentRecord>("incident", id);
    if (!rec || rec.removed) throw notFound();
    return rec;
  };

  const save = async (
    rec: IncidentRecord,
    change: Partial<IncidentRecord>,
    expected: number | undefined,
    events: readonly Omit<IncidentEventRecord, "id" | "at">[] = [],
    drop: readonly (keyof IncidentRecord)[] = [],
  ): Promise<IncidentRecord> => {
    if (expected !== undefined && expected !== rec.version) throw conflict();
    const at = iso(clock());
    let n = rec.events.length;
    const added = events.map((e): IncidentEventRecord => ({ ...e, id: `${rec.id}:e${++n}`, at }));
    const next: Record<string, unknown> = {
      ...rec,
      ...change,
      events: [...rec.events, ...added],
      version: rec.version + 1,
    };
    for (const k of drop) delete next[k];
    try {
      await store.compareAndSet("incident", rec.id, rec.version, next as unknown as IncidentRecord);
    } catch (err) {
      if (isPortError(err, "VersionConflict")) throw conflict();
      throw err;
    }
    return next as unknown as IncidentRecord;
  };

  const queryAll = async <T extends StoredRecord>(
    type: "alert" | "alert-group" | "audit",
    filter: Parameters<RecordStorePort["query"]>[1],
  ): Promise<T[]> => {
    const out: T[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const res: PageResult<T> = await store.query<T>(type, filter, {
        limit: PAGE,
        ...(cursor !== undefined ? { cursor } : {}),
      });
      out.push(...res.items);
      if (res.nextCursor === null) break;
      cursor = res.nextCursor;
    }
    return out;
  };

  const groupOf = (id: string): Promise<AlertGroupRecord | null> =>
    store.get<AlertGroupRecord>("alert-group", id);

  const alertsOf = async (i: IncidentRecord): Promise<AlertRecord[]> => {
    const out: AlertRecord[] = [];
    for (const m of i.members) {
      if (m.kind !== "alert-group") continue;
      const g = await groupOf(m.id);
      if (!g) continue;
      const found = await Promise.all(
        g.memberAlerts.map((a) => store.get<AlertRecord>("alert", a)),
      );
      out.push(...found.filter((a): a is AlertRecord => a !== null));
    }
    return out;
  };

  // --- views ---------------------------------------------------------------------------------

  const summaryOf = (i: IncidentRecord): IncidentSummary => ({
    id: i.id,
    title: i.title,
    severity: i.severity,
    status: i.status,
    entities: [...i.entities],
    declaredAt: i.declaredAt,
    declaredBy: i.declaredBy,
    acknowledgedAt: i.acknowledgedAt ?? null,
    resolvedAt: i.resolution?.at ?? null,
    memberCount: i.members.length,
    noteCount: i.notes.length,
    link: incidentLink(i.id),
    postmortem: i.postmortem ?? null,
  });

  const memberView = async (m: IncidentMemberRecord): Promise<IncidentMemberView> => {
    let label: string | null = null;
    let link: string | null = null;
    if (m.kind === "alert-group") {
      const g = await groupOf(m.id);
      label = g ? `${g.key} (${g.severity}, ${g.state})` : null;
      link = `/inbox/${encodeURIComponent(alertGroupItemId(m.id))}`;
    } else if (m.kind === "inbox-item") {
      link = `/inbox/${encodeURIComponent(m.id)}`;
    }
    return { ...m, label, link };
  };

  const evidenceOf = async (i: IncidentRecord): Promise<IncidentEvidenceRow[]> => {
    const rows: IncidentEvidenceRow[] = [];
    for (const a of await alertsOf(i)) {
      rows.push({
        fact: clip(
          `${a.name} (${a.severity}, ${a.status}): seen ${a.count} ${a.count === 1 ? "time" : "times"}${a.summary ? `. ${a.summary}` : ""}`,
        ),
        source: `alerts: ${a.sender}`,
        at: a.lastSeen,
      });
    }
    return rows.sort((x, y) => (x.at < y.at ? 1 : x.at > y.at ? -1 : 0));
  };

  const eventsOf = async (i: IncidentRecord): Promise<TimelineEventView[]> => {
    const own = incidentTimelineEvents(i);
    const alerts = (await alertsOf(i)).flatMap(alertEvents);
    const group = { id: i.id, title: i.title, link: incidentLink(i.id) };
    return [...own, ...alerts.map((e) => ({ ...e, incident: group }))].sort((a, b) =>
      a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? 1 : -1,
    );
  };

  const viewOf = async (i: IncidentRecord): Promise<IncidentView> => ({
    ...summaryOf(i),
    version: i.version,
    members: await Promise.all(i.members.map(memberView)),
    notes: [...i.notes],
    plans: [...i.plans],
    acknowledgedBy: i.acknowledgedBy ?? null,
    resolution: i.resolution ?? null,
    evidence: await evidenceOf(i),
    events: await eventsOf(i),
    hasDraft: (await store.get<PostmortemDraftRecord>("postmortem", i.id)) !== null,
  });

  // --- the source of a declaration -----------------------------------------------------------

  const entityKeysOf = (keys: readonly (string | null | undefined)[]): string[] => [
    ...new Set(keys.filter((k): k is string => typeof k === "string" && ENTITY_KEY_RE.test(k))),
  ];

  const resolveSource = async (
    from: string,
  ): Promise<{ member: IncidentMemberRef; entities: string[]; label: string }> => {
    const groupId = from.startsWith("alert.group:") ? from.slice("alert.group:".length) : from;
    const g = await groupOf(groupId);
    if (g) {
      return {
        member: { kind: "alert-group", id: g.id },
        entities: entityKeysOf([g.entity]),
        label: `${g.key} (${g.severity})`,
      };
    }
    if (from.startsWith("alert.group:") || !opts.inbox) {
      throw new GateError(
        "incident.source_not_found",
        "That alert group or Inbox item was not found.",
      );
    }
    try {
      const { item } = await opts.inbox.item(from);
      return {
        member: { kind: "inbox-item", id: item.id },
        entities: entityKeysOf([`${item.entity.kind}:${item.entity.id}`]),
        label: item.title,
      };
    } catch (err) {
      if (err instanceof GateError && err.code === "not-found") {
        throw new GateError(
          "incident.source_not_found",
          "That alert group or Inbox item was not found.",
        );
      }
      throw err;
    }
  };

  // --- the service ---------------------------------------------------------------------------

  const memberOf = (
    ref: IncidentMemberRef,
    by: ActorView,
    auto: boolean,
    at: string,
  ): IncidentMemberRecord => ({
    kind: ref.kind,
    id: ref.id,
    addedAt: at,
    addedBy: by,
    auto,
  });

  const postmortemView = async (
    i: IncidentRecord,
    p: PostmortemDraftRecord,
  ): Promise<PostmortemView> => {
    const store_ = opts.knowledge?.();
    const filing =
      store_ === undefined
        ? {
            available: false,
            reason:
              opts.knowledgeUnavailable ??
              "No knowledge store is configured; the draft stays in infra-plane.",
            store: null,
          }
        : store_.capabilities().write
          ? { available: true, reason: null, store: store_.name }
          : {
              available: false,
              reason: `The knowledge store ${store_.name} is read-only; the draft stays in infra-plane.`,
              store: store_.name,
            };
    const note =
      p.origin === "template"
        ? p.fallback === "no-model"
          ? "No model is configured, so this draft is the template filled from the incident's records."
          : p.fallback === "model-failed"
            ? "The model could not be reached, so this draft is the template filled from the incident's records."
            : "The model's reply could not be read, so this draft is the template filled from the incident's records."
        : null;
    return {
      incidentId: i.id,
      version: p.version,
      status: i.postmortem ? "filed" : "draft",
      origin: p.origin,
      fallback: p.fallback,
      note,
      draftedAt: p.draftedAt,
      editedAt: p.editedAt,
      sources: [...p.sources],
      sections: postmortemSectionViews(p.sections),
      filed: i.postmortem ?? null,
      filing,
    };
  };

  const auditFacts = async (i: IncidentRecord, to: Date): Promise<IncidentAuditFact[]> => {
    const entries = await queryAll<AuditEntry>("audit", {
      from: new Date(i.declaredAt),
      to,
    });
    return entries
      .filter(
        (e) =>
          e.outcome === "succeeded" &&
          /^(incident|postmortem)[._]/.test(e.tool) &&
          isChangeAuditTool(operations, e.tool) &&
          e.target?.id === i.id,
      )
      .map((e) => ({
        id: `audit:${e.id}`,
        at: iso(e.at instanceof Date ? e.at : new Date(e.at)),
        tool: e.tool,
        outcome: e.outcome,
        actor: e.actor,
      }));
  };

  async function draft(id: string): Promise<PostmortemView> {
    const i = await load(id);
    const existing = await store.get<PostmortemDraftRecord>("postmortem", i.id);
    if (existing) return postmortemView(i, existing);
    if (i.status !== "resolved") {
      throw new GateError(
        "incident.bad_state",
        "A postmortem is drafted once the incident is resolved.",
      );
    }
    const now = clock();
    const sources = buildPostmortemSources(i, await alertsOf(i), await auditFacts(i, now));
    let origin: "model" | "template" = "template";
    let fallback: PostmortemDraftRecord["fallback"] = "no-model";
    let raw: Record<PostmortemSectionId, string> | null = null;
    if (opts.llm) {
      try {
        const reply = await opts.llm.complete({
          purpose: "answer",
          messages: [
            { role: "system", content: INCIDENT_DRAFT_SYSTEM_PROMPT },
            { role: "user", content: incidentDraftUserPrompt(i, sources) },
          ],
          maxTokens: INCIDENT_DRAFT_MAX_TOKENS,
          deadline: new Date(now.getTime() + INCIDENT_DRAFT_DEADLINE_MS),
        });
        const read = readDraftReply(reply);
        if (read.ok) {
          raw = { ...read.sections };
          origin = "model";
          fallback = null;
        } else fallback = "unreadable";
      } catch {
        fallback = "model-failed";
      }
    }
    const text = raw ?? postmortemTemplate(i, sources);
    const rec: PostmortemDraftRecord = {
      id: i.id,
      version: 1,
      createdAt: now,
      incidentId: i.id,
      origin,
      fallback,
      draftedAt: iso(now),
      editedAt: null,
      editedBy: null,
      sources,
      sections: POSTMORTEM_SECTIONS.map((sid) => ({
        id: sid,
        body: checkPostmortemBody(text[sid] ?? "", sources).body,
      })),
    };
    try {
      await store.put("postmortem", rec);
    } catch (err) {
      if (isPortError(err, "Exists")) {
        const kept = await store.get<PostmortemDraftRecord>("postmortem", i.id);
        if (kept) return postmortemView(i, kept);
      }
      throw err;
    }
    await opts.audit
      ?.record({
        kind: "change",
        actor: { kind: "system" },
        surface: "system",
        tool: "incident.postmortem_draft",
        target: { id: i.id },
        outcome: "succeeded",
        reason: origin === "model" ? "drafted by the model" : `template draft (${fallback})`,
      })
      .catch(() => undefined);
    return postmortemView(i, rec);
  }

  const withFiling = (
    actor: Actor,
    st: KnowledgeStorePort,
    urn: string,
    at: string,
  ): NonNullable<IncidentRecord["postmortem"]> => ({
    urn,
    store: st.name,
    filedAt: at,
    filedBy: actor as ActorView,
  });

  const storeOf = (): KnowledgeStorePort => {
    const st = opts.knowledge?.();
    if (!st || !st.capabilities().write) {
      throw new GateError(
        "postmortem.no_store",
        st
          ? `The knowledge store ${st.name} is read-only; the draft stays in infra-plane.`
          : (opts.knowledgeUnavailable ??
              "No knowledge store is configured; the draft stays in infra-plane."),
      );
    }
    return st;
  };

  const deadline = (): Date => new Date(clock().getTime() + STORE_DEADLINE_MS);

  const storeFailure = (err: unknown): GateError =>
    new GateError(
      "postmortem.store_failed",
      `The knowledge store did not take the postmortem (${isPortError(err) ? err.code : "error"}); the draft stays.`,
    );

  const loadDraft = async (id: string): Promise<PostmortemDraftRecord> => {
    const p = await store.get<PostmortemDraftRecord>("postmortem", id);
    if (!p) throw new GateError("postmortem.not_found", "That incident has no postmortem draft.");
    return p;
  };

  const markdownOf = (i: IncidentRecord, p: PostmortemDraftRecord): string => {
    const parts = postmortemSectionViews(p.sections)
      .filter((s) => s.body.trim() !== "")
      .map((s) => `## ${s.title}\n\n${s.body}`);
    const src = p.sources.map((s) => `- [${s.handle}] ${s.label} (${s.kind} ${s.ref}, ${s.at})`);
    return `# Postmortem: ${i.title}\n\n${parts.join("\n\n")}\n\n## Sources\n\n${src.join("\n")}\n`;
  };

  return {
    suggestAfterMs,

    async list(query) {
      const now = clock().getTime();
      const win = query?.window
        ? Number(query.window.slice(0, -1)) * (query.window.endsWith("d") ? 86_400_000 : 3_600_000)
        : null;
      const all = (await readIncidents(store))
        .filter((i) => query?.status === undefined || i.status === query.status)
        .filter((i) => query?.entity === undefined || i.entities.includes(query.entity))
        .filter(
          (i) =>
            win === null ||
            now - Date.parse(i.declaredAt) <= win ||
            (i.resolution !== undefined && now - Date.parse(i.resolution.at) <= win) ||
            i.status !== "resolved",
        )
        .sort((a, b) => (a.declaredAt < b.declaredAt ? 1 : a.declaredAt > b.declaredAt ? -1 : 0));
      return { incidents: all.map(summaryOf) };
    },

    async get(id) {
      return viewOf(await load(id));
    },

    async describeSource(from) {
      return resolveSource(from);
    },

    declare: (actor, input) =>
      serial(async () => {
        guardOperator(actor);
        const title = input.title.trim();
        if (title === "") throw new GateError("incident.invalid", "An incident needs a title.");
        const source = await resolveSource(input.from);
        const entities =
          input.entities !== undefined ? entityKeysOf(input.entities) : source.entities;
        const now = clock();
        const at = iso(now);
        const id = newId();
        const rec: IncidentRecord = {
          id,
          version: 1,
          createdAt: now,
          title,
          severity: input.severity,
          status: "open",
          entities,
          members: [memberOf(source.member, actor as ActorView, false, at)],
          notes: [],
          plans: [],
          events: [{ id: `${id}:e1`, at, kind: "declared", by: actor as ActorView, text: title }],
          declaredBy: actor as ActorView,
          declaredAt: at,
          removed: false,
        };
        await store.put("incident", rec);
        return viewOf(rec);
      }),

    acknowledge: (actor, id, input) =>
      serial(async () => {
        guardOperator(actor);
        const rec = await load(id);
        if (rec.status !== "open") {
          throw new GateError("incident.bad_state", "Only an open incident can be acknowledged.");
        }
        const at = iso(clock());
        const note = input?.note?.trim();
        const noteId = `n${rec.notes.length + 1}-${rec.version}`;
        const next = await save(
          rec,
          {
            status: "acknowledged",
            acknowledgedBy: actor as ActorView,
            acknowledgedAt: at,
            ...(note
              ? { notes: [...rec.notes, { id: noteId, at, by: actor as ActorView, text: note }] }
              : {}),
          },
          input?.expectedVersion,
          [
            { kind: "acknowledged", by: actor as ActorView, text: null },
            ...(note
              ? [{ kind: "note" as const, by: actor as ActorView, text: note, noteId }]
              : []),
          ],
        );
        return viewOf(next);
      }),

    addNote: (actor, id, input) =>
      serial(async () => {
        guardOperator(actor);
        const rec = await load(id);
        const text = input.text.trim();
        if (text === "") throw new GateError("incident.invalid", "A note needs text.");
        const noteId = `n${rec.notes.length + 1}-${rec.version}`;
        const at = iso(clock());
        const next = await save(
          rec,
          { notes: [...rec.notes, { id: noteId, at, by: actor as ActorView, text }] },
          input.expectedVersion,
          [{ kind: "note", by: actor as ActorView, text, noteId }],
        );
        return { view: await viewOf(next), noteId };
      }),

    removeNote: (actor, id, input) =>
      serial(async () => {
        guardOperator(actor);
        const rec = await load(id);
        if (!rec.notes.some((n) => n.id === input.noteId)) {
          throw new GateError("incident.invalid", "That note is not on the incident.");
        }
        const next = await save(
          rec,
          { notes: rec.notes.filter((n) => n.id !== input.noteId) },
          input.expectedVersion,
          [],
        );
        // The event of the note stays on the incident: the history is not rewritten.
        return viewOf(next);
      }),

    setMembers: (actor, id, input) =>
      serial(async () => {
        guardOperator(actor);
        const rec = await load(id);
        const at = iso(clock());
        const added: IncidentMemberRef[] = [];
        const removed: IncidentMemberRef[] = [];
        let members = [...rec.members];
        for (const ref of input.remove ?? []) {
          if (members.some((m) => sameRef(m, ref))) {
            members = members.filter((m) => !sameRef(m, ref));
            removed.push(ref);
          }
        }
        for (const ref of input.add ?? []) {
          if (members.some((m) => sameRef(m, ref))) continue;
          if (ref.kind === "alert-group" && !(await groupOf(ref.id))) {
            throw new GateError("incident.invalid", "That alert group was not found.");
          }
          members.push(memberOf(ref, actor as ActorView, false, at));
          added.push(ref);
        }
        const next =
          added.length === 0 && removed.length === 0
            ? rec
            : await save(rec, { members }, input.expectedVersion);
        return { view: await viewOf(next), change: { added, removed } };
      }),

    linkPlan: (actor, id, input) =>
      serial(async () => {
        guardOperator(actor);
        const rec = await load(id);
        const linked = rec.plans.some((p) => p.planId === input.planId);
        if (input.unlink) {
          if (!linked) return viewOf(rec);
          return viewOf(
            await save(
              rec,
              { plans: rec.plans.filter((p) => p.planId !== input.planId) },
              input.expectedVersion,
              [{ kind: "note", by: actor as ActorView, text: `Unlinked plan ${input.planId}` }],
            ),
          );
        }
        if (linked) return viewOf(rec);
        if (!(await store.get("plan", input.planId))) {
          throw new GateError("incident.invalid", "That plan was not found.");
        }
        return viewOf(
          await save(
            rec,
            {
              plans: [
                ...rec.plans,
                { planId: input.planId, linkedAt: iso(clock()), by: actor as ActorView },
              ],
            },
            input.expectedVersion,
            [{ kind: "note", by: actor as ActorView, text: `Linked plan ${input.planId}` }],
          ),
        );
      }),

    resolve: (actor, id, input) =>
      serial(async () => {
        guardOperator(actor);
        const rec = await load(id);
        if (rec.status === "resolved") {
          throw new GateError("incident.bad_state", "The incident is already resolved.");
        }
        const text = input.resolution.trim();
        if (text === "") throw new GateError("incident.invalid", "A resolution is required.");
        const at = iso(clock());
        const next = await save(
          rec,
          { status: "resolved", resolution: { text, by: actor as ActorView, at } },
          input.expectedVersion,
          [{ kind: "resolved", by: actor as ActorView, text }],
        );
        startDraft(rec.id);
        return viewOf(next);
      }),

    reopen: (actor, id, input) =>
      serial(async () => {
        guardOperator(actor);
        const rec = await load(id);
        if (rec.status === "open") {
          throw new GateError("incident.bad_state", "The incident is already open.");
        }
        const next = await save(
          rec,
          { status: "open" },
          input?.expectedVersion,
          [{ kind: "reopened", by: actor as ActorView, text: null }],
          ["acknowledgedBy", "acknowledgedAt", "resolution"],
        );
        return viewOf(next);
      }),

    remove: (actor, id, input) =>
      serial(async () => {
        guardOperator(actor);
        const rec = await load(id);
        if (rec.notes.length > 0 || rec.plans.length > 0 || rec.postmortem) {
          throw new GateError(
            "incident.not_deletable",
            "An incident with notes or plans cannot be deleted.",
          );
        }
        await save(rec, { removed: true }, input?.expectedVersion);
        return { id };
      }),

    async postmortem(id) {
      const i = await load(id);
      const p = await store.get<PostmortemDraftRecord>("postmortem", id);
      return p ? postmortemView(i, p) : null;
    },

    editPostmortem: (actor, id, input) =>
      serial(async () => {
        guardOperator(actor);
        const i = await load(id);
        const p = await loadDraft(id);
        if (input.expectedVersion !== undefined && input.expectedVersion !== p.version) {
          throw new GateError("incident.conflict", "The postmortem changed; reload and try again.");
        }
        const previous = p.sections.map((s) => ({ id: s.id, body: s.body }));
        const edits = new Map(input.sections.map((s) => [s.id, s.body]));
        const sections = p.sections.map((s) => {
          const body = edits.get(s.id);
          return body === undefined
            ? s
            : { id: s.id, body: checkPostmortemBody(body, p.sources).body };
        });
        const next: PostmortemDraftRecord = {
          ...p,
          sections,
          version: p.version + 1,
          editedAt: iso(clock()),
          editedBy: actor as ActorView,
        };
        try {
          await store.compareAndSet("postmortem", p.id, p.version, next);
        } catch (err) {
          if (isPortError(err, "VersionConflict")) {
            throw new GateError(
              "incident.conflict",
              "The postmortem changed; reload and try again.",
            );
          }
          throw err;
        }
        return { view: await postmortemView(i, next), previous };
      }),

    filePostmortem: (actor, id, input) =>
      serial(async () => {
        guardOperator(actor);
        const i = await load(id);
        const p = await loadDraft(id);
        const st = storeOf();
        if (i.postmortem && input?.confirmReplace !== true) {
          throw new GateError(
            "postmortem.confirm_replace",
            "A postmortem is already filed for this incident; confirm to replace it.",
          );
        }
        const body = markdownOf(i, p);
        if (body.length > BODY_MAX) {
          throw new GateError(
            "incident.invalid",
            `The postmortem is longer than ${BODY_MAX} characters; shorten it before filing.`,
          );
        }
        const urn = postmortemUrnOf(i.id);
        const now = clock();
        const record = {
          id: urn,
          type: "postmortem" as const,
          schema: 1 as const,
          title: `Postmortem: ${i.title}`.slice(0, 200),
          body,
          tags: ["postmortem"],
          sources: p.sources.slice(0, 50).map((s) => ({
            ref: `incident:${i.id}:${s.kind}:${s.ref}`.slice(0, 500),
            title: s.label.slice(0, 200),
          })),
          createdBy: actorKeyOf(actor),
          createdAt: iso(now),
          incidentId: i.id,
        };
        try {
          // A replacement deletes the filed record first, then puts the edited one.
          if (i.postmortem) await st.delete(urn, deadline());
          await st.put(record, deadline());
        } catch (err) {
          throw storeFailure(err);
        }
        const next = await save(
          i,
          { postmortem: withFiling(actor, st, urn, iso(now)) },
          undefined,
          [{ kind: "postmortem-filed", by: actor as ActorView, text: urn }],
        );
        return postmortemView(next, p);
      }),

    unfilePostmortem: (actor, id) =>
      serial(async () => {
        guardOperator(actor);
        const i = await load(id);
        const p = await loadDraft(id);
        if (!i.postmortem) {
          throw new GateError("incident.bad_state", "The postmortem is not filed.");
        }
        const st = storeOf();
        try {
          await st.delete(i.postmortem.urn, deadline());
        } catch (err) {
          throw storeFailure(err);
        }
        const next = await save(i, {}, undefined, [], ["postmortem"]);
        return postmortemView(next, p);
      }),

    draft,

    joinGroup: (group) =>
      serial(async () => {
        if (group.entity === null) return;
        const active = (await readIncidents(store))
          .filter((i) => isActiveIncident(i) && i.entities.includes(group.entity as string))
          .sort((a, b) =>
            a.declaredAt < b.declaredAt
              ? 1
              : a.declaredAt > b.declaredAt
                ? -1
                : a.id < b.id
                  ? 1
                  : -1,
          );
        const target = active[0];
        if (!target) return;
        if (target.members.some((m) => m.kind === "alert-group" && m.id === group.id)) return;
        const system: ActorView = { kind: "system" };
        await save(
          target,
          {
            members: [
              ...target.members,
              memberOf({ kind: "alert-group", id: group.id }, system, true, iso(clock())),
            ],
          },
          undefined,
        );
        await opts.audit
          ?.record({
            kind: "change",
            actor: system,
            surface: "system",
            tool: "incident.auto_join",
            target: { id: target.id, groupId: group.id },
            outcome: "succeeded",
            reason: `alert group opened on ${group.entity}`,
          })
          .catch(() => undefined);
      }),

    async idle() {
      while (drafts.size > 0) await Promise.allSettled([...drafts]);
      await tail;
    },
  };
};
