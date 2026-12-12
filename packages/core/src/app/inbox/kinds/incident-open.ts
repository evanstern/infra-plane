// incident.open (spec 066 D5, SPEC 6.2): an open or acknowledged incident, under Cannot wait, with
// the Incident pill. Evidence is the member alerts and their grouped events; the body is the chart
// of the first member Inbox item that has one. Acknowledge is the primary action while the
// incident is open; once acknowledged the primary action opens the incident and the secondary one
// opens a plan from it. The item carries the alert groups the incident holds (D4).
import { type EvidenceRow, fingerprintOf, type InboxItem } from "../../../domain/inbox.js";
import type { RecordStorePort } from "../../../ports/record-store.js";
import type { AlertGroupRecord, AlertRecord } from "../../alerts/types.js";
import { isActiveIncident, readIncidents } from "../../incidents/service.js";
import { type IncidentRecord, incidentItemId, incidentLink } from "../../incidents/types.js";
import type { CollectContext, InboxKind } from "../types.js";
import { HEALTH_REPORT, pageOf } from "./check-common.js";

const evidenceOf = async (i: IncidentRecord, store: RecordStorePort): Promise<EvidenceRow[]> => {
  const rows: EvidenceRow[] = [];
  for (const m of i.members) {
    if (m.kind !== "alert-group") continue;
    const g = await store.get<AlertGroupRecord>("alert-group", m.id);
    if (!g) continue;
    const alerts = await Promise.all(
      g.memberAlerts.map((id) => store.get<AlertRecord>("alert", id)),
    );
    for (const a of alerts) {
      if (!a) continue;
      rows.push({
        fact: `${a.name} (${a.severity}, ${a.status}): seen ${a.count} ${a.count === 1 ? "time" : "times"}, last ${a.lastSeen}${a.summary ? `. ${a.summary}` : ""}`,
        source: `alerts: ${a.sender}`,
        at: new Date(a.lastSeen),
        stale: false,
      });
    }
  }
  return rows;
};

const itemOf = async (
  i: IncidentRecord,
  ctx: CollectContext,
  store: RecordStorePort,
): Promise<InboxItem> => {
  const id = incidentItemId(i.id);
  const link = incidentLink(i.id);
  const page = pageOf(i.entities[0] ?? null, ctx);
  const acknowledged = i.status === "acknowledged";
  return {
    id,
    kind: "incident.open",
    group: "cannot-wait",
    pill: { family: "Incident", state: i.status },
    title: i.title,
    entity: page ?? { kind: "incident", id: i.id, name: i.title, href: link },
    since: new Date(i.declaredAt),
    sinceWord: acknowledged ? "acknowledged" : "open",
    deadline: null,
    rankReason: acknowledged
      ? "Cannot wait: an incident is acknowledged and not yet resolved."
      : "Cannot wait: an incident is open and nobody has acknowledged it.",
    fingerprint: fingerprintOf([i.id, i.status, i.members.length]),
    action: acknowledged
      ? { label: "Open incident", href: link }
      : { label: "Acknowledge", href: `${link}?acknowledge=1` },
    secondary: acknowledged
      ? { label: "Open a plan", href: `${link}?plan=1` }
      : { label: "Open incident", href: link },
    evidence: await evidenceOf(i, store),
    report: HEALTH_REPORT,
    note: null,
  };
};

export const incidentOpen: InboxKind = {
  id: "incident.open",
  group: "cannot-wait",
  async collect(ctx) {
    const store = ctx.store;
    if (!store) return [];
    const active = (await readIncidents(store)).filter(isActiveIncident);
    return Promise.all(active.map((i) => itemOf(i, ctx, store)));
  },
};

/**
 * Gives each incident item the chart of the first member Inbox item that has one (D5). Run by the
 * Inbox service once every kind has collected, because the member items come from other kinds.
 */
export const withIncidentBodies = async (
  items: readonly InboxItem[],
  store: RecordStorePort,
): Promise<InboxItem[]> => {
  if (!items.some((i) => i.kind === "incident.open")) return [...items];
  const byId = new Map(items.map((i) => [i.id, i]));
  const incidents = new Map((await readIncidents(store)).map((i) => [incidentItemId(i.id), i]));
  return items.map((item) => {
    if (item.kind !== "incident.open") return item;
    const inc = incidents.get(item.id);
    for (const m of inc?.members ?? []) {
      if (m.kind !== "inbox-item") continue;
      const body = byId.get(m.id)?.body;
      if (body) return { ...item, body };
    }
    return item;
  });
};
