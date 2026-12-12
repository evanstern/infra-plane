// Pass-through tools, the pure parts (spec 078, ADR-0071): which state an offered tool is in, the
// input-schema check (D7), the argument check against it, and how a result is rendered (D6): a
// table of flat rows, or text, and nothing else. Everything here is data in, data out: the relay
// (relay.ts) does the calls and the audit.
import {
  EXT_TABLE_MAX_ROWS,
  EXT_TEXT_MAX_BYTES,
  type ExtEffect,
  type ExtToolState,
  type Scalar,
} from "@infra-plane/contracts";
import type { EffectiveUpstream } from "./client.js";
import { toolDecision, type UpstreamTool } from "./policy.js";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

// ------------------------------------------------------------------------------ input schema

/** Characters of JSON an upstream's `inputSchema` may take before it is not offered. */
export const EXT_SCHEMA_MAX_CHARS = 64 * 1024;
/** A tool name an MCP client can carry: letters, digits, `_` and `-`. */
export const EXT_TOOL_NAME_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * The tool's `inputSchema` when it is usable (D7): a JSON Schema object of type `object`, with
 * `properties` an object and `required` a list of names when they are present. Otherwise null.
 */
export const usableInputSchema = (raw: unknown): Obj | null => {
  if (!isObj(raw) || raw.type !== "object") return null;
  if (raw.properties !== undefined && !isObj(raw.properties)) return null;
  if (
    raw.required !== undefined &&
    !(Array.isArray(raw.required) && raw.required.every((r) => typeof r === "string"))
  ) {
    return null;
  }
  try {
    if (JSON.stringify(raw).length > EXT_SCHEMA_MAX_CHARS) return null;
  } catch {
    return null;
  }
  return raw;
};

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

// ----------------------------------------------------------------------------- offer states

/** What the operator turned on for one tool, and what the server and the policy say now (D2, D7). */
export const extStateOf = (
  up: Pick<EffectiveUpstream, "enabled" | "policy" | "allowTools">,
  tool: UpstreamTool | undefined,
): { readonly state: ExtToolState; readonly detail: string | null } => {
  if (!up.enabled) return { state: "disabled", detail: "The server is turned off." };
  if (!tool) return { state: "missing", detail: "The server no longer lists this tool." };
  if (!toolDecision(up.policy, up.allowTools, tool.name, tool).allowed) {
    return { state: "not-allowed", detail: "The gateway policy does not allow this tool." };
  }
  if (!EXT_TOOL_NAME_PATTERN.test(tool.name)) {
    return {
      state: "schema-invalid",
      detail: "The tool's name has characters an MCP client cannot carry.",
    };
  }
  const schema = isObj(tool.raw) ? tool.raw.inputSchema : undefined;
  if (usableInputSchema(schema) === null) {
    return {
      state: "schema-invalid",
      detail: "The server's input schema is not a JSON Schema object of type object.",
    };
  }
  return { state: "offered", detail: null };
};

/** One configured offer with where it stands right now. */
export interface ExtToolEntry {
  readonly server: string;
  readonly tool: string;
  readonly effect: ExtEffect;
  readonly state: ExtToolState;
  readonly detail: string | null;
  readonly description: string;
  /** The usable input schema; null unless `state` is `offered`. */
  readonly inputSchema: Obj | null;
}

export interface ExtCatalog {
  readonly entries: readonly ExtToolEntry[];
}

/** The entries in the `offered` state. */
export const offeredOf = (catalog: ExtCatalog): ExtToolEntry[] =>
  catalog.entries.filter((e) => e.state === "offered");

// ------------------------------------------------------------------------------- the result

/** A pass-through result as it is rendered and handed to the model (D6): a table or text. */
export type ExtRendered =
  | {
      readonly kind: "table";
      readonly columns: readonly string[];
      readonly rows: readonly Record<string, Scalar>[];
      readonly notice: string | null;
      readonly isError: boolean;
    }
  | {
      readonly kind: "text";
      readonly text: string;
      readonly truncated: boolean;
      readonly notice: string | null;
      readonly isError: boolean;
    };

const isScalar = (v: unknown): v is Scalar =>
  v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean";

/** Rows of a JSON array of flat objects (1 to 200); null for anything else (D6). */
const flatRows = (text: string): { columns: string[]; rows: Record<string, Scalar>[] } | null => {
  const t = text.trim();
  if (!t.startsWith("[")) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(t);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || parsed.length === 0 || parsed.length > EXT_TABLE_MAX_ROWS) {
    return null;
  }
  const columns: string[] = [];
  const rows: Record<string, Scalar>[] = [];
  for (const item of parsed) {
    if (!isObj(item)) return null;
    const row: Record<string, Scalar> = {};
    for (const [k, v] of Object.entries(item)) {
      if (!isScalar(v)) return null;
      if (!columns.includes(k)) columns.push(k);
      row[k] = v;
    }
    rows.push(row);
  }
  return columns.length > 0 && columns.length <= 30 ? { columns, rows } : null;
};

/** Text cut to at most `max` bytes of UTF-8, at a character boundary. */
const cutBytes = (text: string, max: number): { text: string; cut: boolean } => {
  const buf = Buffer.from(text, "utf8");
  if (buf.length <= max) return { text, cut: false };
  let end = max;
  while (end > 0 && ((buf[end] ?? 0) & 0xc0) === 0x80) end--;
  return { text: buf.subarray(0, end).toString("utf8"), cut: true };
};

/**
 * Renders the `result` of an upstream `tools/call`. Text content blocks are joined; image, audio
 * and any other block is dropped with a notice. One text block holding a JSON array of flat
 * objects (1 to 200) is a table; everything else is text, cut at 32 KB with a notice. The
 * rendering never produces markup, a link or a block of another kind.
 */
export const renderExtResult = (result: unknown): ExtRendered => {
  const r = isObj(result) ? result : {};
  const isError = r.isError === true;
  const blocks = Array.isArray(r.content) ? r.content : [];
  const texts: string[] = [];
  let dropped = 0;
  for (const b of blocks) {
    if (isObj(b) && b.type === "text" && typeof b.text === "string") texts.push(b.text);
    else dropped++;
  }
  const notes: string[] = [];
  if (dropped > 0) {
    notes.push(
      `${dropped} non-text content ${dropped === 1 ? "block" : "blocks"} (image, audio or other) ${dropped === 1 ? "was" : "were"} dropped.`,
    );
  }
  if (texts.length === 1 && texts[0] !== undefined) {
    const table = flatRows(texts[0]);
    if (table) {
      return {
        kind: "table",
        columns: table.columns,
        rows: table.rows,
        notice: notes.length > 0 ? notes.join(" ") : null,
        isError,
      };
    }
  }
  const cut = cutBytes(texts.join("\n"), EXT_TEXT_MAX_BYTES);
  if (cut.cut) notes.push(`The text was cut at ${EXT_TEXT_MAX_BYTES / 1024} KB.`);
  return {
    kind: "text",
    text: cut.text,
    truncated: cut.cut,
    notice: notes.length > 0 ? notes.join(" ") : null,
    isError,
  };
};
