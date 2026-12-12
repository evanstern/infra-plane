// Filtering and merging findings across sources (spec 075 FR-004). Pure. A finding's identity is
// `<image>@<candidate>`: two sources that report the same pair become one finding naming both.
import type { ImageMajors, ImageProposal, ImageUpdateType } from "@infra-plane/contracts";
import type { SourceFinding } from "../../ports/image-updates.js";
import { globMatches } from "./tags.js";

export interface SourceFilter {
  readonly ignore: readonly string[];
  /** Globs over `host/stack` or the bare stack name. */
  readonly ignoreStacks: readonly string[];
  readonly majors: ImageMajors;
}

export interface MergedFinding extends SourceFinding {
  /** `<image>@<candidate>`. */
  readonly id: string;
  /** Every source that reported it, sorted. */
  readonly sourceIds: readonly string[];
}

export const findingIdOf = (image: string, candidate: string): string => `${image}@${candidate}`;

const RANK: Readonly<Record<ImageUpdateType, number>> = {
  major: 0,
  minor: 1,
  patch: 2,
  digest: 3,
  other: 4,
};
/** Lower is more urgent: major first. */
export const typeRank = (t: ImageUpdateType): number => RANK[t];

/** One source's findings after its `ignore`, `ignoreStacks` and `majors` settings. */
export const applyFilter = (
  findings: readonly SourceFinding[],
  filter: SourceFilter,
): SourceFinding[] => {
  const out: SourceFinding[] = [];
  for (const f of findings) {
    if (filter.ignore.some((g) => globMatches(g, f.image))) continue;
    if (filter.majors === "exclude" && f.updateType === "major") continue;
    const uses = f.uses.filter(
      (u) =>
        !filter.ignoreStacks.some(
          (g) => globMatches(g, `${u.host}/${u.stack}`) || globMatches(g, u.stack),
        ),
    );
    if (f.uses.length > 0 && uses.length === 0) continue;
    out.push(uses.length === f.uses.length ? f : { ...f, uses });
  }
  return out;
};

const useKey = (u: SourceFinding["uses"][number]): string =>
  `${u.host}\n${u.stack}\n${u.unit}\n${u.file}\n${u.line ?? ""}`;

const betterProposal = (a: ImageProposal | null, b: ImageProposal | null): ImageProposal | null => {
  if (a === null) return b;
  if (b === null) return a;
  if (a.state !== "open" && b.state === "open") return b;
  return a;
};

/** Merges per-source findings into one list, major first, then by image and candidate. */
export const mergeFindings = (
  perSource: readonly { readonly sourceId: string; readonly findings: readonly SourceFinding[] }[],
): MergedFinding[] => {
  const byId = new Map<string, MergedFinding>();
  for (const { sourceId, findings } of perSource) {
    for (const f of findings) {
      const id = findingIdOf(f.image, f.candidate);
      const prior = byId.get(id);
      if (!prior) {
        byId.set(id, { ...f, id, sourceIds: [sourceId] });
        continue;
      }
      const seen = new Set(prior.uses.map(useKey));
      byId.set(id, {
        ...prior,
        sourceIds: [...new Set([...prior.sourceIds, sourceId])].sort(),
        uses: [...prior.uses, ...f.uses.filter((u) => !seen.has(useKey(u)))],
        notes: {
          text: prior.notes.text ?? f.notes.text,
          url: prior.notes.url ?? f.notes.url,
        },
        proposal: betterProposal(prior.proposal, f.proposal),
      });
    }
  }
  return [...byId.values()].sort(
    (a, b) =>
      typeRank(a.updateType) - typeRank(b.updateType) ||
      a.image.localeCompare(b.image) ||
      a.candidate.localeCompare(b.candidate),
  );
};
