// JSON Pointer (RFC 6901) reads and the five assertion ops of a task case (spec 170 D4). Pure: a
// snapshot goes in, a verdict and the value found come out.
import type { EvalAssertion, EvalJson } from "@infra-plane/contracts";

export type PointerRead =
  | { readonly found: true; readonly value: EvalJson }
  | { readonly found: false };

const isObj = (v: unknown): v is Record<string, EvalJson> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** `~1` is `/` and `~0` is `~`, in that order (RFC 6901 section 4). */
const unescapeToken = (t: string): string => t.replace(/~1/g, "/").replace(/~0/g, "~");

/**
 * Reads `pointer` in `doc`. The empty pointer is the whole document. An array index is a plain
 * non-negative integer with no leading zero; `-` and anything else finds nothing.
 */
export const readPointer = (doc: EvalJson, pointer: string): PointerRead => {
  if (pointer === "") return { found: true, value: doc };
  if (!pointer.startsWith("/")) return { found: false };
  let cur: EvalJson = doc;
  for (const raw of pointer.slice(1).split("/")) {
    const token = unescapeToken(raw);
    if (Array.isArray(cur)) {
      if (!/^(0|[1-9][0-9]*)$/.test(token)) return { found: false };
      const i = Number(token);
      if (i >= cur.length) return { found: false };
      cur = cur[i] as EvalJson;
    } else if (isObj(cur)) {
      if (!Object.hasOwn(cur, token)) return { found: false };
      cur = cur[token] as EvalJson;
    } else {
      return { found: false };
    }
  }
  return { found: true, value: cur };
};

/** Deep equality of two JSON values; object key order does not matter. */
export const jsonEqual = (a: EvalJson, b: EvalJson): boolean => {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((x, i) => jsonEqual(x, b[i] as EvalJson))
    );
  }
  if (isObj(a) && isObj(b)) {
    const ka = Object.keys(a);
    return (
      ka.length === Object.keys(b).length &&
      ka.every((k) => Object.hasOwn(b, k) && jsonEqual(a[k] as EvalJson, b[k] as EvalJson))
    );
  }
  return false;
};

export interface AssertionResult {
  readonly assertion: EvalAssertion;
  readonly passed: boolean;
  /** The value at the pointer; absent when the pointer finds nothing. */
  readonly actual?: EvalJson;
}

/**
 * Checks one assertion against the snapshot.
 * - `equals`: the value at the pointer deep-equals `value`.
 * - `exists` / `absent`: the pointer finds a value (null counts) / finds nothing.
 * - `contains`: an array holds an element equal to `value`; a string holds the substring; an
 *   object holds the key.
 * - `count`: the length of an array or string, or the key count of an object, is `value`.
 * A missing pointer fails every op but `absent`.
 */
export const checkAssertion = (snapshot: EvalJson, a: EvalAssertion): AssertionResult => {
  const read = readPointer(snapshot, a.at);
  if (!read.found) return { assertion: a, passed: a.op === "absent" };
  const actual = read.value;
  const want = a.value;
  let passed = false;
  switch (a.op) {
    case "exists":
      passed = true;
      break;
    case "absent":
      passed = false;
      break;
    case "equals":
      passed = want !== undefined && jsonEqual(actual, want);
      break;
    case "contains":
      if (want === undefined) passed = false;
      else if (Array.isArray(actual)) passed = actual.some((x) => jsonEqual(x, want));
      else if (typeof actual === "string")
        passed = typeof want === "string" && actual.includes(want);
      else if (isObj(actual)) passed = typeof want === "string" && Object.hasOwn(actual, want);
      break;
    case "count": {
      const n = Array.isArray(actual)
        ? actual.length
        : typeof actual === "string"
          ? actual.length
          : isObj(actual)
            ? Object.keys(actual).length
            : null;
      passed = n !== null && n === want;
      break;
    }
  }
  return { assertion: a, passed, actual };
};

/** Every assertion, in order. A trial passes `expect` when each one passed. */
export const checkAssertions = (
  snapshot: EvalJson,
  assertions: readonly EvalAssertion[],
): AssertionResult[] => assertions.map((a) => checkAssertion(snapshot, a));
