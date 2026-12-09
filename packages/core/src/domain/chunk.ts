// Chunking of fetched items (research R5, R3).
import type { SourceItem } from "../ports/context-source.js";

export const CHUNK_SIZE = 1200;
export const CHUNK_OVERLAP = 200;
export const MAX_CHUNKS_PER_DOCUMENT_ITEM = 3;

/** Lower-cased word tokens: letters and digits. */
export const wordsOf = (text: string): string[] =>
  text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** How many distinct query words occur in the text. */
export const queryWordCount = (queryWords: ReadonlySet<string>, text: string): number => {
  const have = new Set(wordsOf(text));
  let n = 0;
  for (const w of queryWords) if (have.has(w)) n++;
  return n;
};

/**
 * Splits text into windows of about `size` characters that overlap by `overlap`. A window ends at
 * the last paragraph break in its back half, else the last line break there, else at `size`.
 */
export const splitWindows = (
  text: string,
  size: number = CHUNK_SIZE,
  overlap: number = CHUNK_OVERLAP,
): string[] => {
  const out: string[] = [];
  let pos = 0;
  while (pos < text.length) {
    let end = Math.min(pos + size, text.length);
    if (end < text.length) {
      const floor = pos + Math.floor(size / 2);
      const window = text.slice(0, end);
      const para = window.lastIndexOf("\n\n");
      const line = window.lastIndexOf("\n");
      if (para >= floor) end = para + 2;
      else if (line >= floor) end = line + 1;
    }
    const piece = text.slice(pos, end).trim();
    if (piece) out.push(piece);
    if (end >= text.length) break;
    pos = Math.max(end - overlap, pos + 1);
  }
  return out;
};

/** Live items: whole lines only, packed up to `size`. A line longer than `size` stays whole. */
export const splitLiveLines = (text: string, size: number = CHUNK_SIZE): string[] => {
  const out: string[] = [];
  let cur: string[] = [];
  let len = 0;
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    const add = line.length + (cur.length > 0 ? 1 : 0);
    if (cur.length > 0 && len + add > size) {
      out.push(cur.join("\n"));
      cur = [];
      len = 0;
    }
    len += line.length + (cur.length > 0 ? 1 : 0);
    cur.push(line);
  }
  if (cur.length > 0) out.push(cur.join("\n"));
  return out;
};

/**
 * Chunks one fetched item for the prompt. Document items yield at most three chunks, the ones
 * with the most query words (ties keep document order), returned in document order. Live items
 * are split on whole lines only and are not capped.
 */
export const chunkItem = (item: Pick<SourceItem, "content" | "kind">, query: string): string[] => {
  if (item.kind === "live") return splitLiveLines(item.content);
  const qw = new Set(wordsOf(query));
  const windows = splitWindows(item.content);
  return windows
    .map((text, index) => ({ text, index, score: queryWordCount(qw, text) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, MAX_CHUNKS_PER_DOCUMENT_ITEM)
    .sort((a, b) => a.index - b.index)
    .map((c) => c.text);
};
