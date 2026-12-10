// The safe markdown subset of an answer sentence (specs/016-answer-markdown, FR-007).
// Pure: it returns React nodes and never HTML, so nothing here can inject markup.
import { createElement, Fragment, type ReactNode } from "react";

// Bold (`**x**`, `__x__`), inline code, and a link whose text is kept and whose target is dropped.
const TOKEN = /(\*\*|__)(.+?)\1|`([^`]+)`|\[([^\]]+)\]\([^)]*\)/g;
// Markers that matched no pair are removed, so no raw punctuation shows.
const STRAY = /\*\*|__|`/g;

/** Render the inline subset of `text`. Unmatched markers are dropped; links render as plain text. */
export function renderInline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  const plain = (s: string) => {
    const t = s.replace(STRAY, "");
    if (t) out.push(createElement(Fragment, { key: out.length }, t));
  };
  for (const m of text.matchAll(TOKEN)) {
    plain(text.slice(last, m.index));
    if (m[2] !== undefined) {
      out.push(createElement("strong", { key: out.length }, m[2]));
    } else if (m[3] !== undefined) {
      out.push(createElement("code", { key: out.length }, m[3]));
    } else if (m[4] !== undefined) {
      plain(m[4]);
    }
    last = m.index + m[0].length;
  }
  plain(text.slice(last));
  return out;
}
