// alert.group (spec 059, contracts/surfaces.md "Inbox"): one item per open alert group. A critical
// group is Cannot wait; a warning or info group is This week. Because the item's group follows the
// severity, `group` on the kind is its default and each item carries its own (deviations D15).
// Evidence is one row per member: an alert (sender, name, count, last seen) or a down check. The
// next action opens the entity's Health tab, or the group's own evidence when it is unplaced.
// The item's fingerprint is `alertGroupFingerprint(group)`, which routing also reads (D12).

import type { EvidenceRow, InboxGroup, InboxItem } from "../../../domain/inbox.js";
import type { RecordStorePort } from "../../../ports/record-store.js";
import { alertGroupFingerprint } from "../../alerts/routing.js";
import { type AlertGroupRecord, type AlertRecord, alertGroupItemId } from "../../alerts/types.js";
import { incidentGroupIds } from "../../incidents/service.js";
import { DEFAULT_INCIDENT_SUGGEST_AFTER_MINUTES } from "../../incidents/types.js";
import type { CollectContext, InboxKind } from "../types.js";
import { checkHref, HEALTH_REPORT, isExpiryDetectorCheck, pageOf } from "./check-common.js";

const PAGE = 100;
const MAX_PAGES = 50;

/** The open alert groups; empty when the store holds none or the context has no store. */
export const openAlertGroups = async (
  store: RecordStorePort | undefined,
): Promise<AlertGroupRecord[]> => {
  if (!store) return [];
  const out: AlertGroupRecord[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await store.query<AlertGroupRecord>(
      "alert-group",
      { where: { state: "open" } },
      { limit: PAGE, ...(cursor !== undefined ? { cursor } : {}) },
    );
    out.push(...res.items);
    if (res.nextCursor === null) break;
    cursor = res.nextCursor;
  }
  return out;
};

const itemOf = async (
  g: AlertGroupRecord,
  ctx: CollectContext,
  store: RecordStorePort,
): Promise<InboxItem | null> => {
  const records = await Promise.all(
    g.memberAlerts.map((id) => store.get<AlertRecord>("alert", id)),
  );
  const alerts = records.filter((a): a is AlertRecord => a !== null && a.status === "firing");
  const checks = (ctx.health?.checks ?? []).filter(
    (c) => g.memberChecks.includes(c.id) && c.state === "down" && !isExpiryDetectorCheck(c),
  );
  const members = alerts.length + checks.length;
  if (members === 0) return null;
  // D3: a critical alert open longer than the threshold offers "Declare incident".
  const after = ctx.incidentSuggestAfterMs ?? DEFAULT_INCIDENT_SUGGEST_AFTER_MINUTES * 60_000;
  const suggest = alerts.some(
    (a) => a.severity === "critical" && ctx.now.getTime() - Date.parse(a.firstSeen) > after,
  );

  const id = alertGroupItemId(g.id);
  const page = pageOf(g.entity, ctx);
  const entity = page ?? {
    kind: "alert-group",
    id: g.id,
    name: g.entity ?? g.key,
    href: `/inbox/${encodeURIComponent(id)}`,
  };
  const where = page?.name ?? g.entity ?? g.key;
  const title =
    members > 1
      ? `${members} alerts on ${where}`
      : (alerts[0]?.name ?? checks[0]?.name ?? `Alert on ${where}`);
  const group: InboxGroup = g.severity === "critical" ? "cannot-wait" : "this-week";

  const evidence: EvidenceRow[] = [
    ...alerts.map(
      (a): EvidenceRow => ({
        fact: `${a.name} (${a.severity}): seen ${a.count} ${a.count === 1 ? "time" : "times"}, last ${a.lastSeen}${a.summary ? `. ${a.summary}` : ""}`,
        source: `alerts: ${a.sender}`,
        at: new Date(a.lastSeen),
        stale: false,
      }),
    ),
    ...checks.map(
      (c): EvidenceRow => ({
        fact: `Check ${c.name} (${c.kind}) is down${c.last?.message ? `: ${c.last.message}` : ""}`,
        source: `health: ${c.source}`,
        at: c.last ? new Date(c.last.at) : ctx.now,
        stale: false,
      }),
    ),
  ];

  return {
    id,
    kind: "alert.group",
    group,
    pill: { family: "Check", state: "down" },
    title,
    entity,
    since: new Date(g.openedAt),
    sinceWord: "firing",
    deadline: null,
    rankReason:
      group === "cannot-wait"
        ? `Cannot wait: a critical alert is firing on ${where} and nothing has resolved it.`
        : `This week: ${members === 1 ? "an alert is" : `${members} alerts are`} firing on ${where}.`,
    fingerprint: alertGroupFingerprint(g),
    action: page
      ? { label: "Open the Health tab", href: `${page.href}/health` }
      : { label: "Open the alerts", href: `/inbox/${encodeURIComponent(id)}` },
    secondary: suggest
      ? { label: "Declare incident", href: `/inbox/${encodeURIComponent(id)}?declare=incident` }
      : g.entity !== null && checks[0]
        ? { label: "Open the check", href: checkHref(checks[0].id) }
        : null,
    evidence,
    report: HEALTH_REPORT,
    note: null,
  };
};

export const alertGroup: InboxKind = {
  id: "alert.group",
  group: "this-week",
  async collect(ctx) {
    const store = ctx.store;
    if (!store) return [];
    // D4: a group an open incident holds is carried by the incident's item (SPEC 6.2).
    const held = await incidentGroupIds(store);
    const items = await Promise.all(
      (await openAlertGroups(store))
        .filter((g) => !held.has(g.id))
        .map((g) => itemOf(g, ctx, store)),
    );
    return items.filter((i): i is InboxItem => i !== null);
  },
};
