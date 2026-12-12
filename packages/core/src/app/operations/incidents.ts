// Incident operations (spec 066 D6, ADR-0045). `list_incidents` and `get_incident` are reads the
// default agent tool set offers. Every write is a `record` operation an operator confirms, with a
// preview and an inverse, and stays out of every agent set (OPERATOR_ONLY_OPERATIONS); no agent
// declares, acknowledges, notes, resolves, edits or files (SC-004).
import {
  incidentAcknowledgeRequestSchema,
  incidentDeclareRequestSchema,
  incidentIdSchema,
  incidentListSchema,
  incidentMembersSetRequestSchema,
  incidentNoteAddRequestSchema,
  incidentNoteRemoveRequestSchema,
  incidentPlanLinkRequestSchema,
  incidentResolveRequestSchema,
  incidentsQuerySchema,
  incidentVersionRequestSchema,
  incidentViewSchema,
  postmortemEditRequestSchema,
  postmortemFileRequestSchema,
  postmortemUrnOf,
} from "@infra-plane/contracts";
import { z } from "zod";
import { GateError, isGateError } from "../../domain/plan.js";
import { defineOperation } from "./registry.js";
import {
  type OperationContext,
  type OperationServices,
  type RecordPreview,
  refusalOf,
} from "./types.js";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;
const CONFIGURED = { port: "incidents", feature: "configured" } as const;
const WRITE = { readOnly: false, destructive: false, idempotent: false } as const;
const id = incidentIdSchema.describe("The incident id, from list_incidents.");

const serviceOf = (services: OperationServices) => {
  if (!services.incidents) throw new GateError("unsupported", "Incidents are not configured.");
  return services.incidents;
};

const gated = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (isGateError(err)) throw refusalOf(err);
    throw err;
  }
};

/** The one incident a write would touch, read as it is now. Read-only. */
const incidentPreview = async (
  { services }: OperationContext,
  incidentId: string,
  summary: string,
  note?: string,
): Promise<RecordPreview> => {
  const i = await gated(() => serviceOf(services).get(incidentId));
  return {
    summary,
    reasonRequired: false,
    records: [{ kind: "incident", id: i.id, label: i.title, state: i.status }],
    ...(note ? { note } : {}),
  };
};

const target = (a: { id: string }) => ({ id: a.id });

export const listIncidents = defineOperation({
  id: "list_incidents",
  description:
    "Lists incidents, newest first: each has a title, severity, status (open, acknowledged or " +
    "resolved), entities, when it was declared, acknowledged and resolved, and how many members " +
    "and notes it has. `status` keeps one state, `entity` one entity key, `window` the ones " +
    "active or resolved within the last N hours or days, for example 7d.",
  input: incidentsQuerySchema,
  output: incidentListSchema,
  effect: "read",
  requires: CONFIGURED,
  hints: READ_ONLY,
  evidence: { target: (a) => (a.entity ? `incidents on ${a.entity}` : "incidents") },
  run: ({ services }, q) => gated(() => serviceOf(services).list(q)),
});

export const getIncident = defineOperation({
  id: "get_incident",
  description:
    "Reads one incident by id: its members (alert groups, Inbox items, Timeline events), notes, " +
    "linked plans, the resolution, the evidence from its alerts, its events as one Timeline " +
    "group, and where its postmortem is filed, if it is.",
  input: z.object({ id }),
  output: incidentViewSchema,
  effect: "read",
  requires: CONFIGURED,
  hints: READ_ONLY,
  audit: { target },
  evidence: { target: (a) => `incident ${a.id}` },
  run: ({ services }, a) => gated(() => serviceOf(services).get(a.id)),
});

export const incidentDeclare = defineOperation({
  id: "incident_declare",
  description:
    "Declares an incident from an alert group or any Inbox item (a record write; the operator " +
    "confirms it). The source's entities become the incident's, and the source its first member. " +
    "Undo deletes the incident while it has no notes and no plans. Operator-only.",
  input: incidentDeclareRequestSchema,
  effect: "record",
  requires: CONFIGURED,
  hints: WRITE,
  audit: { resultTarget: (r) => ({ id: (r as { id: string }).id }) },
  preview: async ({ services }, a) => {
    const src = await gated(() => serviceOf(services).describeSource(a.from));
    return {
      summary: `Declare the ${a.severity} incident "${a.title}", grouping ${src.label}`,
      reasonRequired: false,
      records: [
        { kind: src.member.kind, id: src.member.id, label: src.label, state: "member" },
        ...(a.entities ?? src.entities).map((e) => ({
          kind: "entity",
          id: e,
          label: e,
        })),
      ],
    };
  },
  inverse: { operation: "incident_delete", input: (_a, r) => ({ id: (r as { id: string }).id }) },
  run: ({ services, actor }, a) =>
    gated(async () => ({ ...(await serviceOf(services).declare(actor, a)) })),
});

export const incidentAcknowledge = defineOperation({
  id: "incident_acknowledge",
  description:
    "Acknowledges an open incident, with an optional note (a record write). Undo returns it to " +
    "open. Operator-only.",
  input: incidentAcknowledgeRequestSchema.extend({ id }),
  effect: "record",
  requires: CONFIGURED,
  hints: { readOnly: false, destructive: false, idempotent: true },
  audit: { target },
  preview: (ctx, a) => incidentPreview(ctx, a.id, "Acknowledge the incident"),
  inverse: { operation: "incident_reopen", input: (a) => ({ id: a.id }) },
  run: ({ services, actor }, { id: i, ...rest }) =>
    gated(async () => ({ ...(await serviceOf(services).acknowledge(actor, i, rest)) })),
});

export const incidentNoteAdd = defineOperation({
  id: "incident_note_add",
  description: "Adds a note to an incident (a record write). Undo removes the note. Operator-only.",
  input: incidentNoteAddRequestSchema.extend({ id }),
  effect: "record",
  requires: CONFIGURED,
  hints: WRITE,
  audit: { target },
  preview: (ctx, a) =>
    incidentPreview(ctx, a.id, `Add a note to the incident: ${a.text.slice(0, 80)}`),
  inverse: {
    operation: "incident_note_remove",
    input: (a, r) => ({ id: a.id, noteId: (r as { noteId: string }).noteId }),
  },
  run: ({ services, actor }, { id: i, ...rest }) =>
    gated(async () => {
      const r = await serviceOf(services).addNote(actor, i, rest);
      return { ...r.view, noteId: r.noteId };
    }),
});

export const incidentNoteRemove = defineOperation({
  id: "incident_note_remove",
  description:
    "Removes a note from an incident (a record write); the inverse of adding one. Operator-only.",
  input: incidentNoteRemoveRequestSchema.extend({ id }),
  effect: "record",
  requires: CONFIGURED,
  hints: { readOnly: false, destructive: true, idempotent: false },
  audit: { target },
  preview: (ctx, a) => incidentPreview(ctx, a.id, "Remove a note from the incident"),
  run: ({ services, actor }, { id: i, ...rest }) =>
    gated(async () => ({ ...(await serviceOf(services).removeNote(actor, i, rest)) })),
});

export const incidentMembersSet = defineOperation({
  id: "incident_members_set",
  description:
    "Adds or removes members of an incident: alert groups, Inbox items or Timeline events, by id " +
    "(a record write). Undo reverses what changed. Operator-only.",
  input: incidentMembersSetRequestSchema.extend({ id }),
  effect: "record",
  requires: CONFIGURED,
  hints: WRITE,
  audit: { target },
  preview: (ctx, a) =>
    incidentPreview(
      ctx,
      a.id,
      `Add ${a.add?.length ?? 0} and remove ${a.remove?.length ?? 0} members of the incident`,
    ),
  inverse: {
    operation: "incident_members_set",
    input: (a, r) => {
      const c = (r as { change: { added: unknown[]; removed: unknown[] } }).change;
      return { id: a.id, add: c.removed, remove: c.added };
    },
  },
  run: ({ services, actor }, { id: i, ...rest }) =>
    gated(async () => {
      const r = await serviceOf(services).setMembers(actor, i, rest);
      return { ...r.view, change: r.change };
    }),
});

export const incidentPlanLink = defineOperation({
  id: "incident_plan_link",
  description:
    "Links a plan to an incident, or removes the link with `unlink` (a record write). Undo " +
    "reverses it. Operator-only.",
  input: incidentPlanLinkRequestSchema.extend({ id }),
  effect: "record",
  requires: CONFIGURED,
  hints: { readOnly: false, destructive: false, idempotent: true },
  audit: { target },
  preview: (ctx, a) =>
    incidentPreview(ctx, a.id, `${a.unlink ? "Unlink" : "Link"} plan ${a.planId} on the incident`),
  inverse: {
    operation: "incident_plan_link",
    input: (a) => ({ id: a.id, planId: a.planId, unlink: !a.unlink }),
  },
  run: ({ services, actor }, { id: i, ...rest }) =>
    gated(async () => ({ ...(await serviceOf(services).linkPlan(actor, i, rest)) })),
});

export const incidentResolve = defineOperation({
  id: "incident_resolve",
  description:
    "Resolves an incident with a resolution text (a record write). The assistant then drafts " +
    "its postmortem from the incident's records. Undo reopens it. Operator-only.",
  input: incidentResolveRequestSchema.extend({ id }),
  effect: "record",
  requires: CONFIGURED,
  hints: { readOnly: false, destructive: false, idempotent: true },
  audit: { target },
  preview: (ctx, a) =>
    incidentPreview(ctx, a.id, `Resolve the incident: ${a.resolution.slice(0, 80)}`),
  inverse: { operation: "incident_reopen", input: (a) => ({ id: a.id }) },
  run: ({ services, actor }, { id: i, ...rest }) =>
    gated(async () => ({ ...(await serviceOf(services).resolve(actor, i, rest)) })),
});

export const incidentReopen = defineOperation({
  id: "incident_reopen",
  description:
    "Reopens a resolved or acknowledged incident (a record write). The postmortem draft is kept. " +
    "Undo resolves it again. Operator-only.",
  input: incidentVersionRequestSchema.extend({ id }),
  effect: "record",
  requires: CONFIGURED,
  hints: { readOnly: false, destructive: false, idempotent: true },
  audit: { target },
  preview: (ctx, a) => incidentPreview(ctx, a.id, "Reopen the incident"),
  inverse: {
    operation: "incident_resolve",
    input: (a, r) => ({
      id: a.id,
      resolution: (r as { was?: { resolution?: string } }).was?.resolution ?? "Resolved again.",
    }),
  },
  run: ({ services, actor }, { id: i, ...rest }) =>
    gated(async () => {
      const before = await serviceOf(services).get(i);
      const view = await serviceOf(services).reopen(actor, i, rest);
      return { ...view, was: { status: before.status, resolution: before.resolution?.text } };
    }),
});

export const incidentDelete = defineOperation({
  id: "incident_delete",
  description:
    "Deletes an incident that has no notes and no plans (a record write); the inverse of " +
    "declaring one. Operator-only.",
  input: incidentVersionRequestSchema.extend({ id }),
  effect: "record",
  requires: CONFIGURED,
  hints: { readOnly: false, destructive: true, idempotent: true },
  audit: { target },
  preview: (ctx, a) => incidentPreview(ctx, a.id, "Delete the incident"),
  run: ({ services, actor }, { id: i, ...rest }) =>
    gated(async () => ({ ...(await serviceOf(services).remove(actor, i, rest)) })),
});

export const postmortemEdit = defineOperation({
  id: "postmortem_edit",
  description:
    "Edits sections of an incident's postmortem draft (a record write). A sentence with no valid " +
    "[S<n>] citation is marked [inferred]. Undo puts the earlier text back. Operator-only.",
  input: postmortemEditRequestSchema.extend({ id }),
  effect: "record",
  requires: CONFIGURED,
  hints: WRITE,
  audit: { target },
  preview: (ctx, a) =>
    incidentPreview(ctx, a.id, `Edit ${a.sections.length} sections of the postmortem draft`),
  inverse: {
    operation: "postmortem_edit",
    input: (a, r) => ({ id: a.id, sections: (r as { previous: unknown[] }).previous }),
  },
  run: ({ services, actor }, { id: i, ...rest }) =>
    gated(async () => {
      const r = await serviceOf(services).editPostmortem(actor, i, rest);
      return { ...r.view, previous: [...r.previous] };
    }),
});

export const postmortemFile = defineOperation({
  id: "postmortem_file",
  description:
    "Files the postmortem in the knowledge store as urn:infra-plane:postmortem:<incident id>, " +
    "tagged postmortem (a record write; the operator confirms it). Filing again needs " +
    "`confirmReplace`: the filed record is deleted, then the edited one is put. Undo deletes " +
    "it from the store. Operator-only.",
  input: postmortemFileRequestSchema.extend({ id }),
  effect: "record",
  requires: CONFIGURED,
  hints: WRITE,
  audit: { target },
  preview: async (ctx, a) => {
    const svc = serviceOf(ctx.services);
    const i = await gated(() => svc.get(a.id));
    const p = await gated(() => svc.postmortem(a.id));
    if (!p) {
      throw refusalOf(
        new GateError("postmortem.not_found", "That incident has no postmortem draft."),
      );
    }
    if (!p.filing.available) {
      throw refusalOf(
        new GateError("postmortem.no_store", p.filing.reason ?? "Filing is not available."),
      );
    }
    return {
      summary: `File the postmortem as ${postmortemUrnOf(a.id)} in ${p.filing.store}`,
      reasonRequired: false,
      records: [{ kind: "incident", id: i.id, label: i.title, state: i.status }],
      ...(i.postmortem
        ? { note: "A postmortem is already filed; it will be deleted and replaced." }
        : {}),
    };
  },
  inverse: { operation: "postmortem_unfile", input: (a) => ({ id: a.id }) },
  run: ({ services, actor }, { id: i, ...rest }) =>
    gated(async () => ({ ...(await serviceOf(services).filePostmortem(actor, i, rest)) })),
});

export const postmortemUnfile = defineOperation({
  id: "postmortem_unfile",
  description:
    "Deletes a filed postmortem from the knowledge store and clears its URN on the incident; the " +
    "inverse of filing it. Operator-only.",
  input: incidentVersionRequestSchema.extend({ id }),
  effect: "record",
  requires: CONFIGURED,
  hints: { readOnly: false, destructive: true, idempotent: true },
  audit: { target },
  preview: (ctx, a) => incidentPreview(ctx, a.id, "Delete the filed postmortem from the store"),
  run: ({ services, actor }, { id: i }) =>
    gated(async () => ({ ...(await serviceOf(services).unfilePostmortem(actor, i)) })),
});
