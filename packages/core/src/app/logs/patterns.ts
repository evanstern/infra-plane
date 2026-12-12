// Log patterns (spec 061, research R4): core-side templating so every adapter gives the same
// answer, and the comparison of two windows. Pure.
import type { PatternView } from "@infra-plane/contracts";
import type { StoreLogLine } from "../../ports/log-query.js";
import { redactAndCutLine } from "../runtime-logs.js";

export const MAX_TEMPLATE_CHARS = 200;
/** A pattern is rising at this ratio, with at least `RISING_MIN_COUNT` lines now. */
export const RISING_FACTOR = 10;
export const RISING_MIN_COUNT = 20;
/** Most patterns one report lists. */
export const MAX_PATTERNS = 200;

const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const HEX = /\b0x[0-9a-f]+\b|\b(?=[0-9a-f]*[a-f])[0-9a-f]{8,}\b/gi;
const ISO_TIME =
  /\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?|\b\d{2}:\d{2}:\d{2}(?:[.,]\d+)?\b/g;
const IPV4 = /\b\d{1,3}(?:\.\d{1,3}){3}\b/g;
const IPV6 = /\b(?:[0-9a-f]{1,4}:){3,7}[0-9a-f]{1,4}\b/gi;
const NUMBER = /(?<![A-Za-z_])\d+(?:\.\d+)?/g;
const QUOTED = /"[^"\n]*"|'[^'\n]*'/g;

/** The masked template of a line: uuids, hex, times, ips, numbers, then quoted strings. */
export const templateOf = (text: string): string =>
  text
    .replace(UUID, "<uuid>")
    .replace(HEX, "<hex>")
    .replace(ISO_TIME, "<time>")
    .replace(IPV4, "<ip>")
    .replace(IPV6, "<ip>")
    .replace(NUMBER, "<n>")
    .replace(QUOTED, "<str>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TEMPLATE_CHARS);

interface Tally {
  count: number;
  first: StoreLogLine;
  example: StoreLogLine;
}

const tally = (lines: readonly StoreLogLine[]): Map<string, Tally> => {
  const out = new Map<string, Tally>();
  for (const l of lines) {
    const key = templateOf(l.text);
    const t = out.get(key);
    if (!t) out.set(key, { count: 1, first: l, example: l });
    else {
      t.count++;
      if (l.at < t.first.at) t.first = l;
      if (l.at > t.example.at) t.example = l;
    }
  }
  return out;
};

/**
 * New patterns (absent from `previous`) and rising ones, new first, then by count. `entityOf`
 * places a pattern's example line on an entity.
 */
export const computePatterns = (
  current: readonly StoreLogLine[],
  previous: readonly StoreLogLine[],
  entityOf: (line: StoreLogLine) => string | null,
): PatternView[] => {
  const before = tally(previous);
  const out: PatternView[] = [];
  for (const [template, t] of tally(current)) {
    const prev = before.get(template)?.count ?? 0;
    let change: PatternView["change"];
    let factor: number | null = null;
    if (prev === 0) change = "new";
    else if (t.count >= RISING_MIN_COUNT && t.count / prev >= RISING_FACTOR) {
      change = "rising";
      factor = Math.round((t.count / prev) * 10) / 10;
    } else continue;
    out.push({
      template,
      count: t.count,
      previousCount: prev,
      firstSeen: t.first.at.toISOString(),
      example: redactAndCutLine(t.example.text),
      entity: entityOf(t.example),
      change,
      factor,
    });
  }
  out.sort((a, b) => (a.change === b.change ? b.count - a.count : a.change === "new" ? -1 : 1));
  return out.slice(0, MAX_PATTERNS);
};
