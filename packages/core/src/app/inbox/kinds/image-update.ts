// image.update (spec 075, FR-007): one item per image and candidate with an update available. Can
// wait: it is read when the operator has time. The next action opens a bump pull request (a source
// with bump settings, no proposal yet) or reviews the pull request that already carries it. An item
// whose proposal merged or closed, or whose stacks run the candidate, is gone at the next read; one
// a pending deploy plan carries is evidence on that plan's item instead (SPEC 3.2).
import type { ImageUpdateView } from "@infra-plane/contracts";
import { fingerprintOf, type InboxItem } from "../../../domain/inbox.js";
import { notesExcerpt } from "../../image-updates/summaries.js";
import type { InboxKind } from "../types.js";

const UPDATES = "/updates";

const stackKey = (u: { host: string; stack: string }): string => `${u.host}/${u.stack}`;

const typeWord = (v: ImageUpdateView): string =>
  v.needsCare ? "major update (needs care)" : `${v.updateType} update`;

/** The facts of a finding as evidence rows; the summary is marked as the model's. */
export const imageEvidence = (v: ImageUpdateView, at: Date): InboxItem["evidence"] => {
  const source = `image updates: ${v.sourceIds.join(", ")}`;
  const rows: InboxItem["evidence"][number][] = [
    {
      fact: `${v.image}: ${v.current} to ${v.candidate} (${typeWord(v)})`,
      source,
      at,
      stale: v.stale,
    },
  ];
  for (const u of v.uses) {
    rows.push({
      fact: `Used by ${stackKey(u)}, unit ${u.unit} (${u.file}${u.line === null ? "" : `:${u.line}`})`,
      source,
      at,
      stale: v.stale,
    });
  }
  if (v.summary) {
    rows.push({
      fact: `Summary by the model (${v.summary.model}): ${v.summary.text}${v.notes.url ? ` Notes: ${v.notes.url}` : ""}`,
      source: `changelog summary: ${v.image}`,
      at: new Date(v.summary.at),
      stale: false,
    });
  } else {
    const raw = notesExcerpt(v.notes.text);
    rows.push({
      fact:
        raw === null
          ? `No release notes${v.notes.url ? `; see ${v.notes.url}` : ""}`
          : `Release notes (cut): ${raw}${v.notes.url ? ` Notes: ${v.notes.url}` : ""}`,
      source: `release notes: ${v.image}`,
      at,
      stale: v.stale,
    });
  }
  if (v.proposal) {
    rows.push({
      fact: `Pull request ${v.proposal.repo}#${v.proposal.number} (${v.proposal.state}): ${v.proposal.url}`,
      source: `image updates: ${v.sourceIds.join(", ")}`,
      at,
      stale: false,
    });
  }
  return rows;
};

export const imageUpdate: InboxKind = {
  id: "image.update",
  group: "when-you-can",
  collect: (ctx) =>
    (ctx.imageUpdates ?? []).map((v): InboxItem => {
      const first = v.uses[0];
      const at = new Date(v.lastSeen);
      const href = v.proposal?.url ?? UPDATES;
      const action = v.proposal
        ? { label: "Review pull request", href }
        : v.canBump
          ? { label: "Open bump PR", href: `${UPDATES}?update=${encodeURIComponent(v.id)}` }
          : { label: "Review the update", href: `${UPDATES}?update=${encodeURIComponent(v.id)}` };
      return {
        id: `image.update:${v.id}`,
        kind: "image.update",
        group: "when-you-can",
        pill: { family: "Drift", state: "drifted" },
        title: `${v.image} ${v.current} → ${v.candidate}`,
        entity: first
          ? {
              kind: "stack",
              id: stackKey(first),
              name: stackKey(first),
              href: `/estate/stacks/${encodeURIComponent(stackKey(first))}`,
            }
          : { kind: "image", id: v.image, name: v.image, href: UPDATES },
        since: new Date(v.firstSeen),
        sinceWord: "found",
        deadline: null,
        rankReason: `When you can: a ${typeWord(v)} is available for ${v.image}${
          v.uses.length > 0 ? ` (used by ${[...new Set(v.uses.map(stackKey))].join(", ")})` : ""
        }.`,
        fingerprint: fingerprintOf([
          "image.update",
          v.id,
          v.proposal?.url ?? null,
          v.proposal?.state ?? null,
        ]),
        action,
        secondary: v.proposal ? null : { label: "Updates", href: UPDATES },
        evidence: imageEvidence(v, at),
        report: { label: "Updates", href: UPDATES },
        note: v.stale ? "A source could not be read; this is its last result." : null,
      };
    }),
};
