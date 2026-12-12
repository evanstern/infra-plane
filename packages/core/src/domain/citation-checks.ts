// Citation checks, levels 1 and 2, per sentence (research R6).
//
// Level 1: every marker must name a handle in the turn's supplied set. A failing marker is
// removed from the text and counted. A sentence with no valid marker left is flagged uncited.
// Level 2: text inside double quotes, 12 characters or longer, must occur in a cited chunk after
// whitespace and quote normalisation. A quote that occurs in no cited chunk marks every citation
// of the sentence "fail"; with quotes that all match, citations are "pass"; with no long quote,
// "n/a".
import { parseDisagreements, parseMarkers } from "./sentences.js";

export const MIN_QUOTE_LENGTH = 12;

export type Level2Result = "pass" | "fail" | "n/a";

export interface CheckedCitation {
  readonly handle: string;
  readonly level1: "pass";
  readonly level2: Level2Result;
}

export interface CheckedSentence {
  /** The sentence with failed markers removed. Valid markers stay. */
  readonly text: string;
  readonly uncited: boolean;
  /** Level-1 failures: markers dropped, counted per occurrence. */
  readonly droppedMarkers: number;
  /** One entry per distinct valid handle, in order of first appearance. */
  readonly citations: readonly CheckedCitation[];
  /** The sentence carried `[inferred]`; the marker is stripped from `text` (spec 069 D3). */
  readonly inferred: boolean;
  /** The first valid `[Sa differs Sb]`, stripped from `text`; both handles then cite (D4). */
  readonly disagreement: { readonly a: string; readonly b: string } | null;
}

/** Straightens curly quotes and collapses whitespace. */
export const normaliseForQuote = (s: string): string =>
  s
    .replace(/[“”„‟«»]/g, '"')
    .replace(/[‘’‚‛]/g, "'")
    .replace(/\s+/g, " ")
    .trim();

const QUOTE_RE = /"([^"]*)"|“([^”]*)”/g;

/** Quoted spans of the text, normalised, that are long enough to check. */
export const extractQuotes = (text: string): string[] => {
  const withoutMarkers = text.replace(/\[S\d+\]/g, "");
  const out: string[] = [];
  for (const m of withoutMarkers.matchAll(QUOTE_RE)) {
    const q = normaliseForQuote(m[1] ?? m[2] ?? "");
    if (q.length >= MIN_QUOTE_LENGTH) out.push(q);
  }
  return out;
};

/**
 * @param supplied handle to chunk text for every chunk supplied this turn. A chunk with null
 *   text counts as supplied but cannot contain a quote.
 */
export const checkSentence = (
  text: string,
  supplied: ReadonlyMap<string, string | null>,
): CheckedSentence => {
  // Spec 069: the inference and disagreement markers come off the text first. A disagreement
  // marker whose handles were not both supplied (or that names one handle twice) is dropped and
  // counted, like a failing `[Sn]`.
  let dropped = 0;
  const isValid = (d: { a: string; b: string }): boolean =>
    supplied.has(d.a) && supplied.has(d.b) && d.a !== d.b;
  let body = text;
  for (const d of [...parseDisagreements(text)].reverse()) {
    if (!isValid(d)) dropped++;
    const from = body[d.start - 1] === " " ? d.start - 1 : d.start;
    body = body.slice(0, from) + body.slice(d.end);
  }
  // The earliest valid marker wins; a later one is stripped without a second entry.
  const firstValid = parseDisagreements(text).find(isValid);
  const disagreement = firstValid ? { a: firstValid.a, b: firstValid.b } : null;
  const inferred = body.includes("[inferred]");
  if (inferred) body = body.replace(/ ?\[inferred\]/g, "");
  // Both sides of a disagreement cite: add the markers the model did not write.
  if (disagreement) {
    for (const h of [disagreement.a, disagreement.b]) {
      if (!body.includes(`[${h}]`)) body = `${body.replace(/\s+$/, "")} [${h}]`;
    }
  }

  // Level 1, right to left so earlier offsets stay valid while markers are cut out.
  const markers = parseMarkers(body);
  let out = body;
  const valid: string[] = [];
  for (const m of [...markers].reverse()) {
    if (supplied.has(m.handle)) continue;
    const from = out[m.start - 1] === " " ? m.start - 1 : m.start;
    out = out.slice(0, from) + out.slice(m.end);
    dropped++;
  }
  for (const m of markers) {
    if (supplied.has(m.handle) && !valid.includes(m.handle)) valid.push(m.handle);
  }
  if (valid.length === 0) {
    return {
      text: out,
      // An owned inference is not an unsupported claim (spec 069 D3).
      uncited: !inferred,
      droppedMarkers: dropped,
      citations: [],
      inferred,
      disagreement: null,
    };
  }

  // Level 2.
  const quotes = extractQuotes(out);
  let level2: Level2Result = "n/a";
  if (quotes.length > 0) {
    const chunks = valid.map((h) => normaliseForQuote(supplied.get(h) ?? ""));
    level2 = quotes.every((q) => chunks.some((c) => c.includes(q))) ? "pass" : "fail";
  }
  return {
    text: out,
    uncited: false,
    droppedMarkers: dropped,
    citations: valid.map((handle) => ({ handle, level1: "pass" as const, level2 })),
    inferred,
    disagreement,
  };
};
