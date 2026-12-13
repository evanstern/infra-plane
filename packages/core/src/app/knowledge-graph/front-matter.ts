// YAML front matter of a document (spec 132, ADR-0125): the `entities` list a document uses to
// say which entities it is about. Pure. A document without front matter, or with front matter
// that does not parse, declares nothing; it is never an error.
import { DEPENDENCY_ENTITY_KEY_RE } from "@infra-plane/contracts";
import { parse as parseYaml } from "yaml";

/** Longest front matter block read, in characters; a longer one is ignored. */
export const FRONT_MATTER_MAX = 8_000;
/** Most entity keys one document may declare. */
export const FRONT_MATTER_ENTITIES_MAX = 50;

/** The text between the opening `---` line and the closing `---` (or `...`) line, or null. */
export const frontMatterBlock = (text: string): string | null => {
  const t = text.startsWith("﻿") ? text.slice(1) : text;
  const open = /^---[ \t]*\r?\n/.exec(t);
  if (!open) return null;
  const rest = t.slice(open[0].length);
  const close = /^(---|\.\.\.)[ \t]*$/m.exec(rest);
  if (!close) return null;
  const block = rest.slice(0, close.index);
  return block.length > FRONT_MATTER_MAX ? null : block;
};

/** The valid entity keys the front matter lists under `entities`, in order, without repeats. */
export const declaredEntities = (text: string): string[] => {
  const block = frontMatterBlock(text);
  if (block === null) return [];
  let data: unknown;
  try {
    data = parseYaml(block);
  } catch {
    return [];
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return [];
  const raw = (data as Record<string, unknown>).entities;
  const list: unknown[] = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : [];
  const out: string[] = [];
  for (const v of list) {
    if (typeof v !== "string") continue;
    const key = v.trim();
    if (!DEPENDENCY_ENTITY_KEY_RE.test(key) || out.includes(key)) continue;
    out.push(key);
    if (out.length >= FRONT_MATTER_ENTITIES_MAX) break;
  }
  return out;
};
