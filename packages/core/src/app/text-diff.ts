// A line diff of one file as the `diff` display payload (ADR-0024; spec 072 D4). The display block
// keys its lines; a file line is keyed `<path>:<line>` with the line as its value. Context lines
// are counted in `unchanged`, never listed. Past the cap the list is cut and the cut is named in
// `unchanged`'s sibling label, so a reader is never shown a partial diff as a whole one.
import { DIFF_MAX_LINES, type DiffPayload } from "@infra-plane/contracts";

/** Longest file (in lines) the exact diff is computed for; larger files diff as a full rewrite. */
const EXACT_MAX_LINES = 2000;

const linesOf = (text: string): string[] => {
  if (text === "") return [];
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines;
};

type Op = { readonly sign: "-" | "+" | " "; readonly line: string; readonly at: number };

/** Longest common subsequence walk; `at` is the 1-based line number on the side the line is on. */
const edit = (a: string[], b: string[]): Op[] => {
  if (a.length > EXACT_MAX_LINES || b.length > EXACT_MAX_LINES) {
    return [
      ...a.map((line, i): Op => ({ sign: "-", line, at: i + 1 })),
      ...b.map((line, i): Op => ({ sign: "+", line, at: i + 1 })),
    ];
  }
  const n = a.length;
  const m = b.length;
  const t: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const row = t[i] as number[];
      row[j] =
        a[i] === b[j]
          ? ((t[i + 1] as number[])[j + 1] as number) + 1
          : Math.max((t[i + 1] as number[])[j] as number, row[j + 1] as number);
    }
  }
  const out: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ sign: " ", line: a[i] as string, at: j + 1 });
      i++;
      j++;
    } else if (((t[i + 1] as number[])[j] as number) >= ((t[i] as number[])[j + 1] as number)) {
      out.push({ sign: "-", line: a[i] as string, at: i + 1 });
      i++;
    } else {
      out.push({ sign: "+", line: b[j] as string, at: j + 1 });
      j++;
    }
  }
  for (; i < n; i++) out.push({ sign: "-", line: a[i] as string, at: i + 1 });
  for (; j < m; j++) out.push({ sign: "+", line: b[j] as string, at: j + 1 });
  return out;
};

export interface FileDiffInput {
  readonly path: string;
  /** The file now; null when it does not exist yet. */
  readonly before: string | null;
  readonly after: string;
  /** Label of the left side, for example `main`. */
  readonly leftLabel: string;
  /** Label of the right side, for example `proposed`. */
  readonly rightLabel: string;
  readonly asOf: string;
}

/** The diff of one file as a `diff` payload, and whether the list was cut at the cap. */
export const fileDiffPayload = (input: FileDiffInput): { payload: DiffPayload; cut: boolean } => {
  const ops = edit(linesOf(input.before ?? ""), linesOf(input.after));
  const changed = ops.filter((o) => o.sign !== " ");
  const lines = changed.slice(0, DIFF_MAX_LINES).map((o) => ({
    sign: o.sign as "-" | "+",
    key: `${input.path}:${o.at}`,
    value: o.line,
    text: `${o.sign} ${o.line}`,
  }));
  return {
    cut: changed.length > DIFF_MAX_LINES,
    payload: {
      left: {
        label: input.before === null ? `${input.leftLabel} (no such file)` : input.leftLabel,
        handle: input.path,
        asOf: input.asOf,
      },
      right: { label: input.rightLabel, handle: input.path, asOf: input.asOf },
      lines,
      unchanged: ops.length - changed.length,
    },
  };
};
