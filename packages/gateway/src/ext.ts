// Pass-through tools, the pure parts (spec 078, ADR-0071): which state an offered tool is in, the
// input-schema check (D7), and how a result is rendered (D6): a table of flat rows, or text, and
// nothing else. The check of arguments against a schema stays in the app (`ext-arguments.ts`).
// Everything here is data in, data out: the relay (relay.ts) does the calls and the audit.
import {
  EXT_TABLE_MAX_ROWS,
  EXT_TEXT_MAX_BYTES,
  type ExtRendered,
  type ExtToolState,
} from "@infra-plane/contracts";
import type { EffectiveUpstream } from "./client.js";
import { toolDecision, type UpstreamTool } from "./policy.js";

type Obj = Record<string, unknown>;
type CellValue = string | number | boolean | null;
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

// ------------------------------------------------------------------------------- the result

const isCellValue = (v: unknown): v is CellValue =>
  v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean";

/** Rows of a JSON array of flat objects (1 to 200); null for anything else (D6). */
const flatRows = (
  text: string,
): { columns: string[]; rows: Record<string, CellValue>[] } | null => {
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
  const rows: Record<string, CellValue>[] = [];
  for (const item of parsed) {
    if (!isObj(item)) return null;
    const row: Record<string, CellValue> = {};
    for (const [k, v] of Object.entries(item)) {
      if (!isCellValue(v)) return null;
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
