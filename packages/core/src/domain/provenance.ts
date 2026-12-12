// Sentence provenance (spec 069 D2, D4, ADR-0050): derived by the app from a sentence's
// citations, handle kinds and markers, never asked of the model as a label.
import type { Provenance } from "@infra-plane/contracts";
import type { CitationEntry, HandleEntry, SentenceEntry } from "./answer.js";

export interface ProvenanceInput {
  readonly heading: boolean;
  readonly citations: readonly Pick<CitationEntry, "handle" | "level3">[];
  readonly disagreement?: SentenceEntry["disagreement"];
  /** The sentence carried `[inferred]` (D3). */
  readonly inferred: boolean;
}

/**
 * The provenance of one sentence, or null. Precedence: a heading has none; a disagreement is
 * `observed` when either side is live, else `documented`; the inference marker gives `inferred`
 * (its citations read as "based on"); then `observed` when a live handle is cited that level 3
 * has not ruled unsupported; then `documented` when only document handles are cited and at least
 * one is not ruled unsupported. Anything else, including an uncited sentence, is null.
 */
export const deriveProvenance = (
  sentence: ProvenanceInput,
  handles: readonly Pick<HandleEntry, "handle" | "kind">[],
): Provenance | null => {
  if (sentence.heading) return null;
  const kindOf = new Map(handles.map((h) => [h.handle, h.kind]));
  if (sentence.disagreement) {
    const { a, b } = sentence.disagreement;
    return kindOf.get(a) === "live" || kindOf.get(b) === "live" ? "observed" : "documented";
  }
  if (sentence.inferred) return "inferred";
  const standing = sentence.citations.filter(
    (c) => c.level3 !== "unsupported" && kindOf.has(c.handle),
  );
  if (standing.length === 0) return null;
  return standing.some((c) => kindOf.get(c.handle) === "live") ? "observed" : "documented";
};

/** The live side of a disagreement, or null when both sides are documents. */
export const liveSideOf = (
  d: { readonly a: string; readonly b: string },
  handles: readonly Pick<HandleEntry, "handle" | "kind">[],
): string | null => {
  const kindOf = new Map(handles.map((h) => [h.handle, h.kind]));
  if (kindOf.get(d.a) === "live") return d.a;
  if (kindOf.get(d.b) === "live") return d.b;
  return null;
};
