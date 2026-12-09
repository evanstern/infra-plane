// Sentence splitter and citation-marker parser (research R6).
//
// A sentence ends at `.`, `?` or `!` followed by whitespace, at a blank line, or at a list-item
// end. Markers match `\[S(\d+)\]` exactly; every other bracket form is plain text.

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

const LIST_START = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+/;
/** A prefix that could still grow into a list marker once more text arrives. */
const LIST_PREFIX = /^[ \t]*(?:[-*+]|\d+[.)]?)?$/;

interface Cut {
  /** Text of the finished sentence, untrimmed. */
  readonly sentence: string;
  /** Buffer after the cut. */
  readonly rest: string;
}

/** Finds the first sentence end in `buf`, or null when more text is needed. */
const cut = (buf: string, final: boolean): Cut | null => {
  const lead = LIST_START.exec(buf);
  const listItem = lead !== null;
  // A leading "1." is a list marker, not a sentence end.
  for (let i = lead ? lead[0].length : 0; i < buf.length; i++) {
    const ch = buf[i] as string;
    if (ch === "." || ch === "?" || ch === "!") {
      const next = buf[i + 1];
      if (next === undefined) return null;
      if (/\s/.test(next)) return { sentence: buf.slice(0, i + 1), rest: buf.slice(i + 1) };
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
      buf = c.rest;
      const s = c.sentence.trim();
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
