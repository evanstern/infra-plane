// The app's side of pass-through tools (spec 078, ADR-0071; spec 171 D2): the check of an argument
// object against a tool's input schema (plan time and call time), and the entries of a catalog that
// are offered. The gateway builds the catalog; the app only reads it.
import type { ExtCatalog, ExtToolEntry } from "@infra-plane/contracts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

const typeOf = (v: unknown): string =>
  v === null ? "null" : Array.isArray(v) ? "array" : typeof v === "number" ? "number" : typeof v;

const typeMatches = (want: string, v: unknown): boolean =>
  want === "integer" ? typeof v === "number" && Number.isInteger(v) : typeOf(v) === want;

const MAX_DEPTH = 24;
const MAX_ISSUES = 8;

/**
 * Checks a value against the common subset of JSON Schema that tool inputs use: `type`, `enum`,
 * `const`, `properties`, `required`, `additionalProperties: false`, `items`, `minItems`,
 * `maxItems`, `minLength`, `maxLength`, `pattern`, `minimum`, `maximum`, `anyOf`, `oneOf` and
 * `allOf`. A keyword outside the subset (`$ref`, `if`, ...) is not enforced: the upstream checks
 * its own input, and the gateway never widens what it accepts. Returns the issues, at most 8.
 */
export const validateAgainstSchema = (schema: unknown, value: unknown): string[] => {
  const issues: string[] = [];
  const at = (path: string) => (path === "" ? "arguments" : path);
  const walk = (s: unknown, v: unknown, path: string, depth: number): void => {
    if (issues.length >= MAX_ISSUES || depth > MAX_DEPTH || !isObj(s)) return;
    const fail = (msg: string) => {
      if (issues.length < MAX_ISSUES) issues.push(`${at(path)}: ${msg}`);
    };
    if (s.type !== undefined) {
      const types = Array.isArray(s.type) ? s.type : [s.type];
      if (!types.some((t) => typeof t === "string" && typeMatches(t, v))) {
        fail(`must be ${types.join(" or ")}`);
        return;
      }
    }
    if (Array.isArray(s.enum) && !s.enum.some((e) => JSON.stringify(e) === JSON.stringify(v))) {
      fail("must be one of the listed values");
    }
    if ("const" in s && JSON.stringify(s.const) !== JSON.stringify(v))
      fail("must equal the constant");
    if (Array.isArray(s.allOf)) for (const sub of s.allOf) walk(sub, v, path, depth + 1);
    for (const key of ["anyOf", "oneOf"] as const) {
      const subs = s[key];
      if (Array.isArray(subs) && subs.length > 0) {
        const ok = subs.some((sub) => {
          const before = issues.length;
          walk(sub, v, path, depth + 1);
          const clean = issues.length === before;
          issues.length = before;
          return clean;
        });
        if (!ok) fail("matches none of the allowed shapes");
      }
    }
    if (isObj(v)) {
      const props = isObj(s.properties) ? s.properties : {};
      if (Array.isArray(s.required)) {
        for (const r of s.required) {
          if (typeof r === "string" && !(r in v)) fail(`"${r}" is required`);
        }
      }
      for (const [k, sub] of Object.entries(props)) {
        if (k in v) walk(sub, v[k], path === "" ? k : `${path}.${k}`, depth + 1);
      }
      if (s.additionalProperties === false) {
        for (const k of Object.keys(v)) if (!(k in props)) fail(`"${k}" is not an allowed field`);
      } else if (isObj(s.additionalProperties)) {
        for (const [k, val] of Object.entries(v)) {
          if (!(k in props)) walk(s.additionalProperties, val, `${path}.${k}`, depth + 1);
        }
      }
    } else if (Array.isArray(v)) {
      if (typeof s.minItems === "number" && v.length < s.minItems)
        fail(`needs at least ${s.minItems} items`);
      if (typeof s.maxItems === "number" && v.length > s.maxItems)
        fail(`takes at most ${s.maxItems} items`);
      if (s.items !== undefined && isObj(s.items)) {
        for (const [i, item] of v.slice(0, 200).entries()) {
          walk(s.items, item, `${path}[${i}]`, depth + 1);
        }
      }
    } else if (typeof v === "string") {
      if (typeof s.minLength === "number" && v.length < s.minLength)
        fail(`needs at least ${s.minLength} characters`);
      if (typeof s.maxLength === "number" && v.length > s.maxLength)
        fail(`takes at most ${s.maxLength} characters`);
      if (typeof s.pattern === "string") {
        try {
          if (!new RegExp(s.pattern, "u").test(v)) fail("does not match the required pattern");
        } catch {
          // A pattern this engine cannot read is not enforced.
        }
      }
    } else if (typeof v === "number") {
      if (typeof s.minimum === "number" && v < s.minimum) fail(`must be at least ${s.minimum}`);
      if (typeof s.maximum === "number" && v > s.maximum) fail(`must be at most ${s.maximum}`);
      if (typeof s.exclusiveMinimum === "number" && v <= s.exclusiveMinimum) {
        fail(`must be above ${s.exclusiveMinimum}`);
      }
      if (typeof s.exclusiveMaximum === "number" && v >= s.exclusiveMaximum) {
        fail(`must be below ${s.exclusiveMaximum}`);
      }
    }
  };
  walk(schema, value, "", 0);
  return issues;
};

/** The entries in the `offered` state. */
export const offeredOf = (catalog: ExtCatalog): ExtToolEntry[] =>
  catalog.entries.filter((e) => e.state === "offered");
