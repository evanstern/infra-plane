// Shared by the backup kinds: where a subject lives in the web, and the common item fields.
import type { BackupFlag } from "@infra-plane/contracts";
import type { SubjectState } from "../../../domain/backups.js";
import {
  type EvidenceRow,
  fingerprintOf,
  type InboxGroup,
  type InboxItem,
  type InboxLink,
  type InboxPill,
} from "../../../domain/inbox.js";
import type { ServedProof } from "../../backups.js";
import type { CollectContext } from "../types.js";

export type ServedState = SubjectState<ServedProof>;

export const BACKUPS_REPORT: InboxLink = {
  label: "Backups report",
  href: "/estate/reports/backups",
};

/** The subject's entity page and its backups page: a VM's Backups tab, else the report page. */
export const subjectPaths = (state: ServedState) => {
  const { key, kind, name } = state.subject;
  if (kind === "vm") {
    const vmid = key.slice("vm:".length);
    return {
      entity: { kind: "vm", id: vmid, name, href: `/estate/vms/${vmid}` },
      backupsHref: `/estate/vms/${vmid}/backups`,
    };
  }
  const page = `/estate/reports/backups/${encodeURIComponent(key)}`;
  return { entity: { kind: "service", id: key, name, href: page }, backupsHref: page };
};

/** States that carry at least one of the flags, with the flags they carry. */
export const withFlags = (
  ctx: CollectContext,
  wanted: readonly BackupFlag[],
): { state: ServedState; flags: BackupFlag[] }[] =>
  ctx.backups.subjects.flatMap((state) => {
    const flags = state.flags.filter((f) => wanted.includes(f));
    return flags.length > 0 ? [{ state, flags }] : [];
  });

export const sourceLabel = (name: string): string => `backups: ${name}`;

export const proofRow = (state: ServedState): EvidenceRow | null => {
  const p = state.proof.newest;
  if (!p) return null;
  return {
    fact: `Newest restore proof ${p.outcome}, of backup ${p.backupId}`,
    source: "restore proofs",
    at: p.performedAt instanceof Date ? p.performedAt : new Date(p.performedAt),
    stale: false,
  };
};

export interface BackupItemParts {
  readonly kind: string;
  readonly group: InboxGroup;
  readonly state: ServedState;
  /** The flags this item rests on. */
  readonly flags: readonly BackupFlag[];
  readonly pill: InboxPill;
  readonly title: string;
  readonly since: Date | null;
  readonly sinceWord: string;
  readonly rankReason: string;
  readonly action: InboxLink;
  /** A second action; null or absent when the item has one. */
  readonly secondary?: InboxLink | null;
  readonly evidence: readonly EvidenceRow[];
  readonly note?: string;
}

/** An item about one backup subject; the fingerprint is the flags and the newest backup and proof. */
export const backupItem = (p: BackupItemParts): InboxItem => ({
  id: `${p.kind}:${p.state.subject.key}`,
  kind: p.kind,
  group: p.group,
  pill: p.pill,
  title: p.title,
  entity: subjectPaths(p.state).entity,
  since: p.since,
  sinceWord: p.sinceWord,
  deadline: null,
  rankReason: p.rankReason,
  fingerprint: fingerprintOf([
    p.kind,
    [...p.flags].sort(),
    p.state.newest?.id ?? null,
    p.state.proof.newest?.id ?? null,
  ]),
  action: p.action,
  secondary: p.secondary ?? null,
  evidence: p.evidence,
  report: BACKUPS_REPORT,
  note: p.note ?? null,
});

export const backupFlagPill = (state: string): InboxPill => ({ family: "Backup flag", state });
