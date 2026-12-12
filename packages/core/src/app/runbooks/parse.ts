// The runbook parser (spec 118 D1, D3): a pure function over Markdown text. It finds every fenced
// block whose info string starts with `infra-plane`, reads the optional `infra-plane-params`
// block, and reports a block that does not parse as an invalid cell with a reason, never as a
// failure of the whole document. Substitution of `{{name}}` is string-only.
import {
  HOST_COMMAND_MAX_CHARS,
  HOST_COMMAND_TIMEOUT_DEFAULT_SEC,
  HOST_COMMAND_TIMEOUT_MAX_SEC,
  HOST_ENTITY_PATTERN,
  RUNBOOK_CELL_LANG,
  RUNBOOK_COMMAND_LANG,
  RUNBOOK_PARAMS_LANG,
} from "@infra-plane/contracts";
import { parse as parseYaml } from "yaml";

export interface ParamDecl {
  readonly name: string;
  readonly description: string;
  readonly default: string | null;
}

export interface ParsedCell {
  /** 0-based among the document's cells, valid or not. */
  readonly index: number;
  /** `tool` for an `infra-plane` block, `command` for an `infra-plane-sh` block (spec 119). */
  readonly kind: "tool" | "command";
  readonly title: string | null;
  /** Null for a command cell. */
  readonly tool: string | null;
  /** A command cell's host as written (an entity key or one `{{name}}`), and its timeout. */
  readonly host: string | null;
  readonly timeoutSec: number | null;
  /**
   * The input as written; null when the block did not parse. A command cell's input is
   * `{ host, command, timeoutSec }`, so placeholders are found and checked the same way.
   */
  readonly input: Record<string, unknown> | null;
  readonly reason: string | null;
  /** 1-based line of the opening fence. */
  readonly line: number;
}

export type ParsedSegment =
  | { readonly kind: "prose"; readonly text: string }
  | { readonly kind: "cell"; readonly cell: ParsedCell };

export interface ParsedRunbook {
  readonly params: readonly ParamDecl[];
  readonly paramsError: string | null;
  readonly segments: readonly ParsedSegment[];
  readonly cells: readonly ParsedCell[];
}

/** Names a cell may reference without declaring them: the run's own context (D3). */
export const BUILTIN_PARAMS: readonly string[] = ["entity", "vmid"];

const FENCE_OPEN = /^( {0,3})(`{3,}|~{3,})(.*)$/;
const PLACEHOLDER = /\{\{\s*([A-Za-z_][A-Za-z0-9_-]*)\s*\}\}/g;
const WHOLE_PLACEHOLDER = /^\{\{\s*([A-Za-z_][A-Za-z0-9_-]*)\s*\}\}$/;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/** `tool=get_vm title="Read the VM"` as pairs; a bare word has no value. */
const parseInfo = (rest: string): Map<string, string> => {
  const out = new Map<string, string>();
  const re = /([A-Za-z_][A-Za-z0-9_-]*)=(?:"([^"]*)"|(\S+))/g;
  let m: RegExpExecArray | null = re.exec(rest);
  while (m !== null) {
    out.set(m[1] as string, m[2] ?? m[3] ?? "");
    m = re.exec(rest);
  }
  return out;
};

/** Every `{{name}}` in the strings of a value. */
export const placeholdersOf = (value: unknown): string[] => {
  const out: string[] = [];
  const walk = (v: unknown): void => {
    if (typeof v === "string") {
      for (const m of v.matchAll(PLACEHOLDER)) out.push(m[1] as string);
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (isRecord(v)) Object.values(v).forEach(walk);
  };
  walk(value);
  return out;
};

const parseParams = (body: string): { params: ParamDecl[]; error: string | null } => {
  let doc: unknown;
  try {
    doc = parseYaml(body);
  } catch (e) {
    return { params: [], error: `params block is not valid YAML: ${firstLine(e)}` };
  }
  if (doc === null || doc === undefined) return { params: [], error: null };
  if (!isRecord(doc)) return { params: [], error: "params block must be a map of name to details" };
  const params: ParamDecl[] = [];
  for (const [name, raw] of Object.entries(doc)) {
    if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(name)) {
      return { params: [], error: `param name "${name}" is not a plain word` };
    }
    const d = raw === null || raw === undefined ? {} : raw;
    if (typeof d === "string") {
      params.push({ name, description: d, default: null });
      continue;
    }
    if (!isRecord(d)) return { params: [], error: `param ${name} must be a map` };
    const def = d.default;
    if (def !== undefined && def !== null && typeof def === "object") {
      return { params: [], error: `param ${name}: default must be a scalar` };
    }
    params.push({
      name,
      description: typeof d.description === "string" ? d.description : "",
      default: def === undefined || def === null ? null : String(def),
    });
  }
  return { params, error: null };
};

const firstLine = (e: unknown): string =>
  (e instanceof Error ? e.message : String(e)).split("\n")[0] ?? "";

/**
 * Parses a runbook. `toolReason(id)` returns why a tool id cannot be used in a cell, or null when
 * it can; the registry is the caller's, so the parser stays pure.
 */
export const parseRunbook = (
  text: string,
  toolReason: (tool: string) => string | null,
): ParsedRunbook => {
  const lines = text.split(/\r?\n/);
  const segments: ParsedSegment[] = [];
  const cells: ParsedCell[] = [];
  let params: ParamDecl[] = [];
  let paramsError: string | null = null;
  let paramsSeen = false;
  let prose: string[] = [];
  const flush = (): void => {
    if (prose.length > 0 && prose.some((l) => l.trim() !== "")) {
      segments.push({ kind: "prose", text: prose.join("\n") });
    }
    prose = [];
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i] as string;
    const open = FENCE_OPEN.exec(line);
    if (!open) {
      prose.push(line);
      i++;
      continue;
    }
    const fence = open[2] as string;
    const info = (open[3] as string).trim();
    // The block's body runs to a closing fence of the same character and at least the same length.
    let end = i + 1;
    while (end < lines.length) {
      const t = (lines[end] as string).trim();
      if (t.length >= fence.length && t.split("").every((c) => c === fence[0])) break;
      end++;
    }
    const body = lines.slice(i + 1, end).join("\n");
    const word = info.split(/\s+/)[0] ?? "";
    const closed = end < lines.length;
    if (word === RUNBOOK_PARAMS_LANG) {
      if (!paramsSeen) {
        paramsSeen = true;
        const r = parseParams(body);
        params = r.params;
        paramsError = r.error;
      }
      // Not rendered as prose or as a cell: the Run dialog shows the params.
      flush();
    } else if (word === RUNBOOK_CELL_LANG) {
      flush();
      const cell = parseCell(cells.length, i + 1, info, body, closed, toolReason);
      cells.push(cell);
      segments.push({ kind: "cell", cell });
    } else if (word === RUNBOOK_COMMAND_LANG) {
      flush();
      const cell = parseCommandCell(cells.length, i + 1, info, body, closed);
      cells.push(cell);
      segments.push({ kind: "cell", cell });
    } else {
      prose.push(...lines.slice(i, closed ? end + 1 : end));
    }
    i = closed ? end + 1 : end;
  }
  flush();

  // A placeholder no param declares cannot be filled: the cell is invalid (D3).
  const known = new Set([...BUILTIN_PARAMS, ...params.map((p) => p.name)]);
  const checked = cells.map((c) => {
    if (c.reason !== null || c.input === null) return c;
    const unknown = placeholdersOf(c.input).find((n) => !known.has(n));
    return unknown === undefined
      ? c
      : { ...c, reason: `the input uses {{${unknown}}}, which the runbook does not declare` };
  });
  const byIndex = new Map(checked.map((c) => [c.index, c]));
  return {
    params,
    paramsError,
    cells: checked,
    segments: segments.map((s) =>
      s.kind === "cell" ? { kind: "cell", cell: byIndex.get(s.cell.index) ?? s.cell } : s,
    ),
  };
};

const parseCell = (
  index: number,
  line: number,
  info: string,
  body: string,
  closed: boolean,
  toolReason: (tool: string) => string | null,
): ParsedCell => {
  const attrs = parseInfo(info.slice(RUNBOOK_CELL_LANG.length));
  const tool = attrs.get("tool") ?? null;
  const title = attrs.get("title") ?? null;
  const invalid = (reason: string, input: Record<string, unknown> | null = null): ParsedCell => ({
    index,
    kind: "tool",
    title,
    tool,
    host: null,
    timeoutSec: null,
    input,
    reason,
    line,
  });
  if (!closed) return invalid("the block is never closed");
  if (tool === null || tool === "") return invalid("the block names no tool (tool=<operation id>)");
  const why = toolReason(tool);
  if (why !== null) return invalid(why);
  let doc: unknown;
  try {
    doc = parseYaml(body);
  } catch (e) {
    return invalid(`the input is not valid YAML: ${firstLine(e)}`);
  }
  const input = doc === null || doc === undefined ? {} : doc;
  if (!isRecord(input)) return invalid("the input must be a map of field to value");
  return {
    index,
    kind: "tool",
    title,
    tool,
    host: null,
    timeoutSec: null,
    input,
    reason: null,
    line,
  };
};

/** The one placeholder a command cell's `host=` may be. */
const HOST_PLACEHOLDER = WHOLE_PLACEHOLDER;

/**
 * A command cell (spec 119 D1): `infra-plane-sh host=<entity> title="..." timeout=<seconds>`, the
 * body being the command text. A block that cannot run says why; the rest of the document still runs.
 */
const parseCommandCell = (
  index: number,
  line: number,
  info: string,
  body: string,
  closed: boolean,
): ParsedCell => {
  const attrs = parseInfo(info.slice(RUNBOOK_COMMAND_LANG.length));
  const title = attrs.get("title") ?? null;
  const host = attrs.get("host") ?? null;
  const timeoutText = attrs.get("timeout");
  const timeoutSec =
    timeoutText === undefined ? HOST_COMMAND_TIMEOUT_DEFAULT_SEC : Number(timeoutText);
  const command = body.replace(/\s+$/, "");
  const base = { index, kind: "command" as const, title, tool: null, host, line };
  const invalid = (reason: string): ParsedCell => ({
    ...base,
    timeoutSec: Number.isInteger(timeoutSec) ? timeoutSec : null,
    input: null,
    reason,
  });
  if (!closed) return invalid("the block is never closed");
  if (host === null || host === "") {
    return invalid("the block names no host (host=vm:<id>, host=node:<name> or host={{entity}})");
  }
  if (!HOST_ENTITY_PATTERN.test(host) && !HOST_PLACEHOLDER.test(host)) {
    return invalid("host must be vm:<vmid>, node:<name> or one {{parameter}}");
  }
  if (
    !/^[0-9]+$/.test(timeoutText ?? "0") ||
    !Number.isInteger(timeoutSec) ||
    timeoutSec < 1 ||
    timeoutSec > HOST_COMMAND_TIMEOUT_MAX_SEC
  ) {
    return invalid(
      `timeout must be a whole number of seconds from 1 to ${HOST_COMMAND_TIMEOUT_MAX_SEC}`,
    );
  }
  if (command.trim() === "") return invalid("the command is empty");
  if (command.includes("\0")) return invalid("the command holds a NUL character");
  if (command.length > HOST_COMMAND_MAX_CHARS) {
    return invalid(`the command is longer than ${HOST_COMMAND_MAX_CHARS} characters`);
  }
  return { ...base, timeoutSec, input: { host, command, timeoutSec }, reason: null };
};

/** Single-quotes a value for a POSIX shell: one word, whatever it holds. */
export const shellQuote = (value: string): string => `'${value.replace(/'/g, `'\\''`)}'`;

/** A command cell's resolved input: the host and the command with every value quoted (D2). */
export interface ResolvedCommand {
  readonly host: string;
  readonly command: string;
  readonly timeoutSec: number;
}

/**
 * Fills a command cell. `host` is replaced as plain text and must then be an entity key. In the
 * command, every `{{name}}` becomes the value single-quoted, so a value is always one shell word
 * and cannot add syntax; do not put a placeholder inside quotes of your own. Throws Error naming
 * the problem.
 */
export const resolveCommand = (
  input: Record<string, unknown>,
  values: Readonly<Record<string, string>>,
): ResolvedCommand => {
  const get = (name: string): string => {
    const v = values[name];
    if (v === undefined || v === "") throw new Error(`no value for {{${name}}}`);
    if (v.includes("\0")) throw new Error(`the value of {{${name}}} holds a NUL character`);
    return v;
  };
  const rawHost = String(input.host ?? "");
  const host = rawHost.replace(PLACEHOLDER, (_m, n: string) => get(n)).trim();
  if (!HOST_ENTITY_PATTERN.test(host))
    throw new Error("the host must resolve to vm:<vmid> or node:<name>");
  const command = String(input.command ?? "").replace(PLACEHOLDER, (_m, n: string) =>
    shellQuote(get(n)),
  );
  if (command.length > HOST_COMMAND_MAX_CHARS) {
    throw new Error(`the command is longer than ${HOST_COMMAND_MAX_CHARS} characters once filled`);
  }
  const timeoutSec = Number(input.timeoutSec ?? HOST_COMMAND_TIMEOUT_DEFAULT_SEC);
  return { host, command, timeoutSec };
};

/** The derived values of a run: `vmid` from an `entity` of the form `vm:<n>`. */
export const withDerived = (values: Readonly<Record<string, string>>): Record<string, string> => {
  const out: Record<string, string> = { ...values };
  const m = /^vm:([1-9][0-9]*)$/.exec(out.entity ?? "");
  if (out.vmid === undefined && m) out.vmid = m[1] as string;
  return out;
};

/**
 * Replaces `{{name}}` in every string of `input`. A string that is exactly one placeholder whose
 * value is a whole number becomes that number, so `vmid: "{{vmid}}"` fits an integer field; every
 * other placeholder is spliced in as text. Throws Error naming the first missing value.
 */
export const substitute = (
  input: Record<string, unknown>,
  values: Readonly<Record<string, string>>,
): Record<string, unknown> => {
  const get = (name: string): string => {
    const v = values[name];
    if (v === undefined || v === "") throw new Error(`no value for {{${name}}}`);
    return v;
  };
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") {
      const whole = WHOLE_PLACEHOLDER.exec(v);
      if (whole) {
        const val = get(whole[1] as string);
        return /^(0|[1-9][0-9]{0,14})$/.test(val) ? Number(val) : val;
      }
      return v.replace(PLACEHOLDER, (_m, n: string) => get(n));
    }
    if (Array.isArray(v)) return v.map(walk);
    if (isRecord(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(input) as Record<string, unknown>;
};
