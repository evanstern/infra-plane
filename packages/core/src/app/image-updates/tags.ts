// Tag parsing and comparison (spec 075, R3), and the small image-reference helpers the sources
// share. Pure: no I/O. A tag is `[v]MAJOR[.MINOR[.PATCH[.BUILD]]][-suffix]` or a date
// `YYYY[-.]MM[-.]DD[-suffix]`. Candidates share the prefix, shape, part count and suffix of the
// current tag; the highest above it wins. Pre-release words are never candidates unless asked.
import type { ImageUpdateType } from "@infra-plane/contracts";

export interface ParsedTag {
  readonly raw: string;
  /** "v" or "". */
  readonly prefix: string;
  readonly shape: "version" | "date";
  readonly nums: readonly number[];
  /** What follows the numbers, with any pre-release word taken out (`alpine`, `rootless`). */
  readonly suffix: string;
  /** The tag carries a pre-release word (`rc1`, `beta.2`, `dev`). */
  readonly pre: boolean;
  /** Date shape only: the separator between its parts. */
  readonly sep: string;
}

const PRE_TOKEN = /^(rc|beta|alpha|dev|pre|preview|snapshot|nightly|canary)\.?\d*$/i;
const DATE_RE = /^(\d{4})([-.])(\d{2})\2(\d{2})(?:[-.](.+))?$/;
const VERSION_RE = /^(v?)(\d+(?:\.\d+){0,3})(?:-(.+))?$/;

const splitSuffix = (raw: string | undefined): { suffix: string; pre: boolean } => {
  if (raw === undefined || raw === "") return { suffix: "", pre: false };
  const tokens = raw.split("-");
  const pre = tokens.some((t) => PRE_TOKEN.test(t));
  return { suffix: tokens.filter((t) => !PRE_TOKEN.test(t)).join("-"), pre };
};

/** The parts of a version-shaped or date-shaped tag; null for anything else. */
export const parseTag = (tag: string): ParsedTag | null => {
  const d = DATE_RE.exec(tag);
  if (d) {
    const [y, m, day] = [Number(d[1]), Number(d[3]), Number(d[4])];
    if (y >= 1900 && y <= 2999 && m >= 1 && m <= 12 && day >= 1 && day <= 31) {
      const { suffix, pre } = splitSuffix(d[5]);
      return {
        raw: tag,
        prefix: "",
        shape: "date",
        nums: [y, m, day],
        suffix,
        pre,
        sep: d[2] ?? "-",
      };
    }
  }
  const v = VERSION_RE.exec(tag);
  if (!v?.[2]) return null;
  const { suffix, pre } = splitSuffix(v[3]);
  return {
    raw: tag,
    prefix: v[1] ?? "",
    shape: "version",
    nums: v[2].split(".").map(Number),
    suffix,
    pre,
    sep: "",
  };
};

const sameFamily = (a: ParsedTag, b: ParsedTag): boolean =>
  a.prefix === b.prefix &&
  a.shape === b.shape &&
  a.sep === b.sep &&
  a.nums.length === b.nums.length &&
  a.suffix === b.suffix;

/** Negative when `a` is lower than `b`. Callers compare tags of one family only. */
const compareParsed = (a: ParsedTag, b: ParsedTag): number => {
  for (let i = 0; i < a.nums.length; i++) {
    const d = (a.nums[i] ?? 0) - (b.nums[i] ?? 0);
    if (d !== 0) return d;
  }
  if (a.pre !== b.pre) return a.pre ? -1 : 1;
  return a.raw < b.raw ? -1 : a.raw > b.raw ? 1 : 0;
};

/** The update type of going from `current` to `candidate`, by the first part that differs. */
export const classifyUpdate = (current: string, candidate: string): ImageUpdateType => {
  const a = parseTag(current);
  const b = parseTag(candidate);
  if (!a || !b || a.shape !== "version" || b.shape !== "version") return "other";
  for (let i = 0; i < Math.max(a.nums.length, b.nums.length); i++) {
    if ((a.nums[i] ?? 0) !== (b.nums[i] ?? 0))
      return i === 0 ? "major" : i === 1 ? "minor" : "patch";
  }
  return "other";
};

export interface CandidatePick {
  /** The current tag is version-shaped or date-shaped. */
  readonly comparable: boolean;
  readonly candidate: string | null;
  readonly updateType: ImageUpdateType | null;
  /** Tags that are not version-shaped (`latest`, branch names), skipped. */
  readonly notComparable: number;
}

/** The highest tag of `current`'s family above it, and how many tags could not be compared. */
export const pickCandidate = (
  current: string,
  tags: readonly string[],
  opts: { readonly prerelease: boolean },
): CandidatePick => {
  const cur = parseTag(current);
  const notComparable = tags.filter((t) => parseTag(t) === null).length;
  if (!cur) return { comparable: false, candidate: null, updateType: null, notComparable };
  let best: ParsedTag | null = null;
  for (const t of tags) {
    const p = parseTag(t);
    if (!p || !sameFamily(cur, p)) continue;
    if (p.pre && !opts.prerelease) continue;
    if (compareParsed(p, cur) <= 0) continue;
    if (best === null || compareParsed(p, best) > 0) best = p;
  }
  return {
    comparable: true,
    candidate: best?.raw ?? null,
    updateType: best ? classifyUpdate(current, best.raw) : null,
    notComparable,
  };
};

export interface ImageRef {
  /** The repository, with a registry host and port when written. */
  readonly image: string;
  readonly tag: string | null;
  readonly digest: string | null;
}

/** Splits `repo[:tag][@digest]`; a colon before the last slash is a registry port, not a tag. */
export const splitImageRef = (ref: string): ImageRef => {
  let rest = ref;
  let digest: string | null = null;
  const at = rest.indexOf("@");
  if (at >= 0) {
    digest = rest.slice(at + 1);
    rest = rest.slice(0, at);
  }
  const colon = rest.lastIndexOf(":");
  if (colon > rest.lastIndexOf("/")) {
    return { image: rest.slice(0, colon), tag: rest.slice(colon + 1), digest };
  }
  return { image: rest, tag: null, digest };
};

/** False when the reference is written with a variable (`${TAG}`, `{{ x }}`, `$TAG`). */
export const isLiteralImage = (ref: string): boolean => !/\$|\{\{/.test(ref);

/** A glob where `*` matches any run of characters (slashes too) and `?` one character. */
export const globMatches = (pattern: string, value: string): boolean => {
  const re = pattern
    .split("")
    .map((c) => (c === "*" ? ".*" : c === "?" ? "." : c.replace(/[.+^${}()|[\]\\]/g, "\\$&")))
    .join("");
  return new RegExp(`^${re}$`).test(value);
};
