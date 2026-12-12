// secret.rotation-overdue (spec 057, SPEC 6.2): a secret whose last revision is older than its
// rotation rule. When you can. One item per secret; the action opens its runbook when the rule
// names one, else the Secrets page. The item names the secret and its age, never a value.
import type { SecretInventory, SecretRow } from "@infra-plane/contracts";
import { type EvidenceRow, fingerprintOf, type InboxItem } from "../../../domain/inbox.js";
import type { InboxKind } from "../types.js";

const SECRETS = { label: "Secrets", href: "/secrets" } as const;

const runbookHref = (row: SecretRow): string | null => {
  const rb = row.rule?.runbook ?? null;
  return rb !== null && /^https?:\/\//.test(rb) ? rb : null;
};

const itemOf = (row: SecretRow, inv: SecretInventory): InboxItem => {
  const at = new Date(inv.readAt);
  const age = row.ageDays ?? 0;
  const every = row.rule?.rotateEveryDays ?? 0;
  const runbook = runbookHref(row);
  const evidence: EvidenceRow[] = [
    {
      fact: `Last revised ${age} days ago; the rule rotates it every ${every} days`,
      source: `secrets: ${row.entry?.sourceId ?? "inventory"}`,
      at,
      stale: false,
    },
  ];
  if (row.refs.length > 0) {
    const where = [...new Set(row.refs.map((r) => `${r.host}/${r.stack}`))].join(", ");
    evidence.push({
      fact: `Referenced by ${where}`,
      source: "secrets: references",
      at,
      stale: false,
    });
  }
  return {
    id: `secret.rotation-overdue:${row.key}`,
    kind: "secret.rotation-overdue",
    group: "when-you-can",
    pill: { family: "Secret", state: "overdue" },
    title: `Secret ${row.name} is overdue for rotation`,
    entity: { kind: "secret", id: row.key, name: row.name, href: SECRETS.href },
    since: row.entry?.revisedAt ? new Date(row.entry.revisedAt) : null,
    sinceWord: "found",
    deadline: null,
    rankReason: `When you can: ${row.name} is ${age} days old and its rule says ${every}.`,
    fingerprint: fingerprintOf([
      "secret.rotation-overdue",
      row.key,
      every,
      row.entry?.revisedAt ?? null,
    ]),
    action: runbook
      ? { label: "Open the runbook", href: runbook }
      : { label: "Open the Secrets page", href: SECRETS.href },
    secondary: runbook ? { label: "Open the Secrets page", href: SECRETS.href } : null,
    evidence,
    report: SECRETS,
    note: null,
  };
};

export const secretRotationOverdue: InboxKind = {
  id: "secret.rotation-overdue",
  group: "when-you-can",
  collect: (ctx) => {
    const inv = ctx.secrets;
    if (!inv) return [];
    return inv.rows.filter((r) => r.state === "overdue").map((r) => itemOf(r, inv));
  },
};
