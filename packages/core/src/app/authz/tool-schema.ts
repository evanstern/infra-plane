// The zod to Cedar type mapper (ADR-0133 decision 3, spec 172 D3). A tool's input, after its zod
// schema accepted it, is passed to Cedar as `context.input`, typed from that same schema:
//   z.string / z.enum -> String, z.number().int() -> Long, z.boolean -> Bool,
//   z.array(x) -> Set<x>, z.object -> a record (optional fields become optional attributes),
//   nested records to depth 4.
// Anything else (non-integer numbers, unions of different types, records with dynamic keys,
// transforms, literals) is left out; `omitted` lists the paths so the generated schema and the
// policy help page can say so. Pure: no Cedar, no I/O.
import type { z } from "zod";

export type CedarType =
  | { readonly kind: "String" }
  | { readonly kind: "Long" }
  | { readonly kind: "Bool" }
  | { readonly kind: "Set"; readonly element: CedarType }
  | { readonly kind: "Record"; readonly attrs: readonly CedarAttr[] };

export interface CedarAttr {
  readonly name: string;
  readonly type: CedarType;
  readonly required: boolean;
}

export interface ToolInputType {
  /** The type of `context.input`; null when nothing of the input can be typed. */
  readonly type: CedarType | null;
  /** Paths left out of the type, in schema order (`input.name`, `input.items[]`). */
  readonly omitted: readonly string[];
}

/** Records nest at most this deep (the input itself is level 1). */
export const MAX_RECORD_DEPTH = 4;

// zod 4 keeps its definition under `_zod.def`; only the fields read here are typed.
interface Def {
  readonly type: string;
  readonly innerType?: ZodLike;
  readonly element?: ZodLike;
  readonly shape?: Readonly<Record<string, ZodLike>>;
  readonly options?: readonly ZodLike[];
  readonly format?: string;
  readonly checks?: readonly { readonly _zod: { readonly def: { readonly format?: string } } }[];
}
interface ZodLike {
  readonly _zod: { readonly def: Def };
}
const defOf = (s: unknown): Def => (s as ZodLike)._zod.def;

const INT_FORMATS: ReadonlySet<string> = new Set(["safeint", "int32", "uint32"]);

const isInteger = (d: Def): boolean =>
  (d.format !== undefined && INT_FORMATS.has(d.format)) ||
  (d.checks ?? []).some(
    (c) => c._zod.def.format !== undefined && INT_FORMATS.has(c._zod.def.format),
  );

const same = (a: CedarType, b: CedarType): boolean => cedarTypeText(a) === cedarTypeText(b);

interface Walk {
  readonly omitted: string[];
}

/** The Cedar type of one schema node; null (and a path in `omitted`) when it cannot be typed. */
const typeOf = (schema: unknown, path: string, depth: number, w: Walk): CedarType | null => {
  const d = defOf(schema);
  switch (d.type) {
    case "string":
    case "enum":
      return { kind: "String" };
    case "boolean":
      return { kind: "Bool" };
    case "number":
      if (isInteger(d)) return { kind: "Long" };
      break;
    case "array": {
      const element = d.element === undefined ? null : typeOf(d.element, `${path}[]`, depth, w);
      if (element !== null) return { kind: "Set", element };
      return null;
    }
    case "object": {
      if (depth > MAX_RECORD_DEPTH || d.shape === undefined) break;
      const attrs: CedarAttr[] = [];
      for (const [name, field] of Object.entries(d.shape)) {
        const fd = defOf(field);
        const optional = fd.type === "optional" || fd.type === "default" || fd.type === "nullable";
        const inner = optional ? unwrap(field) : field;
        const type = typeOf(inner, `${path}.${name}`, depth + 1, w);
        if (type !== null) attrs.push({ name, type, required: !optional });
      }
      return { kind: "Record", attrs };
    }
    case "union": {
      const types = (d.options ?? []).map((o) => typeOf(o, path, depth, { omitted: [] }));
      const first = types[0];
      if (first && types.every((t) => t !== null && same(t, first))) return first;
      break;
    }
    default:
      break;
  }
  if (!w.omitted.includes(path)) w.omitted.push(path);
  return null;
};

/** Strips optional, default and nullable wrappers (the attribute is optional instead). */
const unwrap = (schema: unknown): unknown => {
  let cur = schema;
  for (;;) {
    const d = defOf(cur);
    if ((d.type === "optional" || d.type === "default" || d.type === "nullable") && d.innerType) {
      cur = d.innerType;
    } else return cur;
  }
};

/** The Cedar type of a tool's input schema, and the paths left out. */
export const cedarTypeOfInput = (schema: unknown): ToolInputType => {
  const w: Walk = { omitted: [] };
  const top = unwrap(schema);
  if (defOf(top).type !== "object") return { type: null, omitted: ["input"] };
  const type = typeOf(top, "input", 1, w);
  return { type, omitted: w.omitted };
};

/** Cedar schema text of a type: `{ "a": String, "b"?: Set<Long> }`. */
export function cedarTypeText(type: CedarType): string {
  switch (type.kind) {
    case "String":
    case "Long":
    case "Bool":
      return type.kind;
    case "Set":
      return `Set<${cedarTypeText(type.element)}>`;
    case "Record":
      return type.attrs.length === 0
        ? "{}"
        : `{ ${type.attrs
            .map(
              (a) => `${JSON.stringify(a.name)}${a.required ? "" : "?"}: ${cedarTypeText(a.type)}`,
            )
            .join(", ")} }`;
  }
}

/**
 * The validated input cut down to exactly the typed attributes, as plain JSON for Cedar. Returns
 * undefined when the value does not fit the type (then the call carries no `context.input`).
 */
export const projectInput = (type: CedarType, value: unknown): unknown => {
  switch (type.kind) {
    case "String":
      return typeof value === "string" ? value : undefined;
    case "Bool":
      return typeof value === "boolean" ? value : undefined;
    case "Long":
      return typeof value === "number" && Number.isSafeInteger(value) ? value : undefined;
    case "Set": {
      if (!Array.isArray(value)) return undefined;
      const out: unknown[] = [];
      for (const item of value) {
        const p = projectInput(type.element, item);
        if (p === undefined) return undefined;
        out.push(p);
      }
      return out;
    }
    case "Record": {
      if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined;
      const src = value as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const a of type.attrs) {
        const p = src[a.name] === undefined ? undefined : projectInput(a.type, src[a.name]);
        if (p === undefined) {
          if (a.required) return undefined;
          continue;
        }
        out[a.name] = p;
      }
      return out;
    }
  }
};
