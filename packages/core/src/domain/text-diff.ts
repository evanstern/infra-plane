// A small line diff for the compose-diff preview (spec 058): unified hunks with context, computed
// from two revisions of the same declared files. Pure; no I/O.

const MAX_CELLS = 4_000_000;

type Op = { kind: " " | "+" | "-"; text: string };

/** Edit script between two line lists: common head and tail trimmed, then an LCS of the middle. */
const editScript = (a: readonly string[], b: readonly string[]): Op[] => {
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  ) {
    tail++;
  }
  const am = a.slice(head, a.length - tail);
  const bm = b.slice(head, b.length - tail);
  const ops: Op[] = a.slice(0, head).map((text) => ({ kind: " ", text }));
  if (am.length * bm.length > MAX_CELLS) {
    // Too large to align: the middle is shown as removed then added.
    for (const text of am) ops.push({ kind: "-", text });
    for (const text of bm) ops.push({ kind: "+", text });
  } else {
    const w = bm.length + 1;
    const lcs = new Uint32Array((am.length + 1) * w);
    for (let i = am.length - 1; i >= 0; i--) {
      for (let j = bm.length - 1; j >= 0; j--) {
        lcs[i * w + j] =
          am[i] === bm[j]
            ? (lcs[(i + 1) * w + j + 1] ?? 0) + 1
            : Math.max(lcs[(i + 1) * w + j] ?? 0, lcs[i * w + j + 1] ?? 0);
      }
    }
    let i = 0;
    let j = 0;
    while (i < am.length && j < bm.length) {
      if (am[i] === bm[j]) {
        ops.push({ kind: " ", text: am[i] ?? "" });
        i++;
        j++;
      } else if ((lcs[(i + 1) * w + j] ?? 0) >= (lcs[i * w + j + 1] ?? 0)) {
        ops.push({ kind: "-", text: am[i] ?? "" });
        i++;
      } else {
        ops.push({ kind: "+", text: bm[j] ?? "" });
        j++;
      }
    }
    for (; i < am.length; i++) ops.push({ kind: "-", text: am[i] ?? "" });
    for (; j < bm.length; j++) ops.push({ kind: "+", text: bm[j] ?? "" });
  }
  for (const text of a.slice(a.length - tail)) ops.push({ kind: " ", text });
  return ops;
};

const lines = (s: string): string[] => {
  if (s === "") return [];
  const out = s.split("\n");
  if (out[out.length - 1] === "") out.pop();
  return out;
};

/** Unified diff of one file; empty string when the texts are equal. */
export const unifiedFileDiff = (
  path: string,
  before: string | null,
  after: string | null,
  context = 3,
): string => {
  if (before === after) return "";
  const ops = editScript(lines(before ?? ""), lines(after ?? ""));
  const keep = new Array<boolean>(ops.length).fill(false);
  ops.forEach((op, idx) => {
    if (op.kind === " ") return;
    for (let k = Math.max(0, idx - context); k <= Math.min(ops.length - 1, idx + context); k++) {
      keep[k] = true;
    }
  });
  const out: string[] = [
    `--- ${before === null ? "/dev/null" : `a/${path}`}`,
    `+++ ${after === null ? "/dev/null" : `b/${path}`}`,
  ];
  let oldLine = 1;
  let newLine = 1;
  let idx = 0;
  while (idx < ops.length) {
    if (!keep[idx]) {
      const op = ops[idx] as Op;
      if (op.kind !== "+") oldLine++;
      if (op.kind !== "-") newLine++;
      idx++;
      continue;
    }
    const start = idx;
    let oldCount = 0;
    let newCount = 0;
    const hunk: string[] = [];
    while (idx < ops.length && keep[idx]) {
      const op = ops[idx] as Op;
      hunk.push(`${op.kind}${op.text}`);
      if (op.kind !== "+") oldCount++;
      if (op.kind !== "-") newCount++;
      idx++;
    }
    out.push(`@@ -${oldLine},${oldCount} +${newLine},${newCount} @@`, ...hunk);
    oldLine += oldCount;
    newLine += newCount;
    void start;
  }
  return out.join("\n");
};

export interface DiffFile {
  readonly path: string;
  readonly content: string;
}

/** Unified diff of two sets of files by path; files that did not change are left out. */
export const unifiedDiff = (before: readonly DiffFile[], after: readonly DiffFile[]): string => {
  const b = new Map(before.map((f) => [f.path, f.content]));
  const a = new Map(after.map((f) => [f.path, f.content]));
  const paths = [...new Set([...b.keys(), ...a.keys()])].sort();
  return paths
    .map((p) => unifiedFileDiff(p, b.get(p) ?? null, a.get(p) ?? null))
    .filter((d) => d !== "")
    .join("\n");
};
