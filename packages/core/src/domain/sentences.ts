// Sentence splitter and citation-marker parser (research R6).
//
// A sentence ends at `.`, `?` or `!` followed by whitespace, at a blank line, or at a list-item
// end. Markers match `\[S(\d+)\]` exactly, plus `[inferred]` and `[Sa differs Sb]` (spec 069);
// every other bracket form is plain text.

export const MARKER_PATTERN = "\\[S(\\d+)\\]";

export interface Marker {
  /** `S<digits>`, exactly as written. */
  readonly handle: string;
  readonly start: number;
  readonly end: number;
}

export const parseMarkers = (text: string): Marker[] =>
  [...text.matchAll(new RegExp(MARKER_PATTERN, "g"))].map((m) => ({
    handle: `S${m[1]}`,
    start: m.index ?? 0,
    end: (m.index ?? 0) + m[0].length,
  }));

/** The inference marker (spec 069 D3): exactly this text, lower case. */
export const INFERRED_MARKER = "[inferred]";
/** `[S2 differs S5]` (spec 069 D4): single spaces, upper-case S, digits only. */
export const DISAGREEMENT_PATTERN = "\\[S(\\d+) differs S(\\d+)\\]";

export interface DisagreementMarker {
  readonly a: string;
  readonly b: string;
  readonly start: number;
  readonly end: number;
}

export const parseDisagreements = (text: string): DisagreementMarker[] =>
  [...text.matchAll(new RegExp(DISAGREEMENT_PATTERN, "g"))].map((m) => ({
    a: `S${m[1]}`,
    b: `S${m[2]}`,
    start: m.index ?? 0,
    end: (m.index ?? 0) + m[0].length,
  }));

/** Start offsets of each `[inferred]` in the text. */
export const parseInferred = (text: string): number[] =>
  [...text.matchAll(/\[inferred\]/g)].map((m) => m.index ?? 0);

/** A marker that leads the text: `[Sn]`, `[inferred]` or `[Sa differs Sb]`. */
const LEADING_MARKER = /^(?:\[S\d+\]|\[inferred\]|\[S\d+ differs S\d+\])/;
/** A prefix that could still grow into a marker once more text arrives. */
const markerPrefix = (body: string): boolean => {
  if (!body.startsWith("[")) return false;
  const rest = body.slice(1);
  if (rest === "") return true;
  if (INFERRED_MARKER.slice(1).startsWith(rest)) return true;
  const m = /^S\d*(.*)$/.exec(rest);
  if (!m) return false;
  const tail = m[1] ?? "";
  // "[S12" is a prefix of both forms; " differs S" and the second handle follow a first digit.
  if (tail === "") return true;
  if (!/^S\d+/.test(rest)) return false;
  const joined = " differs S";
  if (joined.startsWith(tail)) return true;
  return /^ differs S\d*$/.test(tail);
};

const LIST_START = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+/;
/** A prefix that could still grow into a list marker once more text arrives. */
const LIST_PREFIX = /^[ \t]*(?:[-*+]|\d+[.)]?)?$/;

const HEADING_HASHES = /^#{1,6}\s+\S/;
const HEADING_BOLD = /^(?:\*\*[^*]+\*\*|__[^_]+__):?$/;
const HEADING_BOLD_COLON_INSIDE = /^(?:\*\*[^*]+:\*\*|__[^_]+:__)$/;
const ABBREVIATION_END = /\b(?:e\.g|i\.e|cf|vs)$/i;

/**
 * A heading line makes no claim: `## Title`, or a line wholly wrapped in `**` or `__` (an
 * optional `:` inside or outside). A line with a `[Sn]` marker is a claim, not a heading.
 */
export const isHeadingLine = (line: string): boolean => {
  const t = line.trim();
  if (t === "" || parseMarkers(t).length > 0) return false;
  return HEADING_HASHES.test(t) || HEADING_BOLD.test(t) || HEADING_BOLD_COLON_INSIDE.test(t);
};

/** The heading text with its markers removed; a trailing `:` is kept. */
export const stripHeading = (line: string): string => {
  const t = line.trim();
  if (HEADING_HASHES.test(t)) return t.replace(/^#{1,6}\s+/, "").trim();
  const m = /^(\*\*|__)(.+?)\1(:?)$/.exec(t);
  return m ? `${m[2] ?? ""}${m[3] ?? ""}`.trim() : t;
};

interface Cut {
  /** Text of the finished sentence, untrimmed. */
  readonly sentence: string;
  /** Buffer after the cut. */
  readonly rest: string;
  /** True for a heading line: markers on the next line belong to the next sentence. */
  readonly heading?: true;
}

/** Finds the first sentence end in `buf`, or null when more text is needed. */
const cut = (buf: string, final: boolean): Cut | null => {
  // A heading ends at its newline, with or without a blank line after it.
  const nl = buf.indexOf("\n");
  const firstLine = nl === -1 ? buf : buf.slice(0, nl);
  // A `#` line ends at its newline even when a marker makes it a claim rather than a label.
  const isHeading = isHeadingLine(firstLine);
  if (isHeading || HEADING_HASHES.test(firstLine.trim())) {
    if (nl !== -1) {
      const rest = buf.slice(nl + 1);
      return isHeading
        ? { sentence: firstLine, rest, heading: true }
        : { sentence: firstLine, rest };
    }
    if (!final) return null;
  }
  const lead = LIST_START.exec(buf);
  const listItem = lead !== null;
  // A leading "1." is a list marker, not a sentence end.
  for (let i = lead ? lead[0].length : 0; i < buf.length; i++) {
    const ch = buf[i] as string;
    if (ch === "." || ch === "?" || ch === "!") {
      if (ch === "." && ABBREVIATION_END.test(buf.slice(0, i))) continue;
      // Markers written straight after the terminator ("Claim.[S1] Next") stay with it.
      let j = i + 1;
      for (;;) {
        const next = buf[j];
        if (next === undefined) return null;
        if (/\s/.test(next)) return { sentence: buf.slice(0, j), rest: buf.slice(j) };
        const tail = buf.slice(j);
        const full = LEADING_MARKER.exec(tail);
        if (full) {
          j += full[0].length;
          continue;
        }
        // "[", "[S" or "[S12" may still become a marker: wait for more text.
        if (markerPrefix(tail)) return null;
        break;
      }
    } else if (ch === "\n") {
      const after = buf.slice(i + 1);
      if (/^[ \t]*\n/.test(after)) return { sentence: buf.slice(0, i), rest: after };
      if (listItem) return { sentence: buf.slice(0, i), rest: after };
      if (after === "" || /^[ \t]*$/.test(after)) {
        if (!final) return null;
        continue;
      }
      if (LIST_START.test(after)) return { sentence: buf.slice(0, i), rest: after };
      if (!final && LIST_PREFIX.test(after)) return null;
    }
  }
  return null;
};

interface Taken {
  /** Markers pulled off the front, each preceded by one space. */
  readonly markers: string;
  readonly rest: string;
}

/** Moves markers that lead `rest` onto the sentence before. Null: more text is needed to decide. */
const takeLeadingMarkers = (rest: string, final: boolean): Taken | null => {
  let markers = "";
  let tail = rest;
  for (;;) {
    const body = tail.replace(/^\s+/, "");
    const m = LEADING_MARKER.exec(body);
    if (m) {
      markers += ` ${m[0]}`;
      tail = body.slice(m[0].length);
      continue;
    }
    if (!final && (body === "" || markerPrefix(body))) return null;
    return { markers, rest: tail };
  }
};

export interface SentenceSplitter {
  /** Adds streamed text and returns the sentences it completed. */
  push(delta: string): string[];
  /** Returns the unfinished remainder, if any, once the stream has ended. */
  flush(): string[];
}

export const createSentenceSplitter = (): SentenceSplitter => {
  let buf = "";
  const drain = (final: boolean): string[] => {
    const out: string[] = [];
    for (;;) {
      buf = buf.replace(/^\s+/, "");
      if (buf === "") break;
      const c = cut(buf, final);
      if (!c) break;
      // Markers that lead what follows belong to this sentence ("Claim. [S1] Next."). They may
      // arrive in a later chunk, so the sentence waits until non-marker text, or the end of
      // the stream, shows that no marker is coming.
      if (c.heading) {
        buf = c.rest;
        const h = c.sentence.trim();
        if (h !== "") out.push(h);
        continue;
      }
      const t = takeLeadingMarkers(c.rest, final);
      if (t === null) break;
      buf = t.rest;
      const s = `${c.sentence.trim()}${t.markers}`;
      if (s !== "") out.push(s);
    }
    return out;
  };
  return {
    push(delta) {
      buf += delta;
      return drain(false);
    },
    flush() {
      const out = drain(true);
      const rest = buf.trim();
      buf = "";
      if (rest !== "") out.push(rest);
      return out;
    },
  };
};

/** Splits complete text; the streaming splitter in one call. */
export const splitSentences = (text: string): string[] => {
  const s = createSentenceSplitter();
  return [...s.push(text), ...s.flush()];
};
