// hygiene.attention (spec 048 D6, SPEC 6.2): a host with security updates pending or a reboot
// required. When you can. One item per host; it clears when a later collection no longer shows it
// (or when the facts have gone stale, since a host then shows as not collected).
import type { HygieneRow } from "@infra-plane/contracts";
import {
  type EvidenceRow,
  fingerprintOf,
  type InboxEntity,
  type InboxItem,
  type InboxLink,
} from "../../../domain/inbox.js";
import type { CollectContext, InboxKind } from "../types.js";

export const HYGIENE_REPORT: InboxLink = {
  label: "Hygiene report",
  href: "/estate/reports/hygiene",
};

const entityOf = (row: HygieneRow): InboxEntity => {
  const at = row.entity.indexOf(":");
  const kind = row.entity.slice(0, at);
  const id = row.entity.slice(at + 1);
  const name = row.name ?? (kind === "vm" ? `VM ${id}` : id);
  const href = kind === "vm" ? `/estate/vms/${id}` : `/estate/nodes/${encodeURIComponent(id)}`;
  return { kind, id, name, href };
};

const itemOf = (row: HygieneRow, now: Date): InboxItem => {
  const entity = entityOf(row);
  const security = row.state === "security";
  const at = row.collectedAt ? new Date(row.collectedAt) : now;
  const source = `hygiene: ${entity.name}`;
  const evidence: EvidenceRow[] = [];
  if (row.updates) {
    evidence.push({
      fact: `${row.updates.pending} updates pending, ${row.updates.security} of them security`,
      source,
      at,
      stale: false,
    });
  }
  if (row.reboot?.required) {
    evidence.push({
      fact: `Reboot required${row.reboot.reason ? `: ${row.reboot.reason}` : ""}`,
      source,
      at,
      stale: false,
    });
  }
  return {
    id: `hygiene.attention:${row.entity}`,
    kind: "hygiene.attention",
    group: "when-you-can",
    pill: { family: "Hygiene", state: row.state },
    title: security
      ? `${entity.name}: security updates pending`
      : `${entity.name}: reboot required`,
    entity,
    since: row.collectedAt ? new Date(row.collectedAt) : null,
    sinceWord: "found",
    deadline: null,
    rankReason: security
      ? `When you can: ${entity.name} has security updates that are not installed.`
      : `When you can: ${entity.name} needs a reboot to finish installing updates.`,
    fingerprint: fingerprintOf([
      "hygiene.attention",
      row.entity,
      row.state,
      row.updates?.pending ?? null,
      row.updates?.security ?? null,
      row.reboot?.required ?? null,
    ]),
    action: { label: "Open the Health tab", href: `${entity.href}/health` },
    secondary:
      row.patchable && entity.kind === "vm" && (row.updates?.security ?? 0) > 0
        ? {
            label: "Plan security updates",
            href: `${entity.href}/health?plan=host.patch&scope=security`,
          }
        : null,
    evidence,
    report: HYGIENE_REPORT,
    note: null,
  };
};

export const hygieneAttention: InboxKind = {
  id: "hygiene.attention",
  group: "when-you-can",
  collect: (ctx: CollectContext) =>
    (ctx.hygiene?.rows ?? [])
      .filter((r) => r.state === "security" || r.state === "reboot")
      .map((r) => itemOf(r, ctx.now)),
};
