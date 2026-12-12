// Reads the units of one compose file (spec 056 R2): `services:` keys are the units and each
// `image:` is the reference as written, variables unresolved. Uses the `yaml` package with pretty
// errors so a bad file is reported with its line.

import type { DeclaredUnit } from "@infra-plane/core";
import { isMap, isScalar, LineCounter, type Node, parseDocument } from "yaml";

export type ComposeResult =
  | { readonly ok: true; readonly units: DeclaredUnit[] }
  | { readonly ok: false; readonly message: string };

const firstLine = (text: string): string => text.split("\n")[0] ?? text;

/** The 1-based line a node starts on; null when it has no position. */
const lineOf = (node: unknown, lc: LineCounter): number | null => {
  const range = (node as Node | null | undefined)?.range;
  return range ? lc.linePos(range[0]).line : null;
};

export const readCompose = (text: string, file: string): ComposeResult => {
  const lc = new LineCounter();
  const doc = parseDocument(text, { prettyErrors: true, lineCounter: lc, uniqueKeys: true });
  const err = doc.errors[0];
  if (err) {
    const line = err.linePos?.[0]?.line;
    return {
      ok: false,
      message: `${line !== undefined ? `line ${line}: ` : ""}${firstLine(err.message)}`,
    };
  }
  const top = doc.contents;
  if (top === null) return { ok: true, units: [] };
  if (!isMap(top)) return { ok: false, message: "the top level is not a mapping" };
  const services = top.items.find((p) => isScalar(p.key) && p.key.value === "services");
  if (!services || services.value === null || services.value === undefined) {
    return { ok: true, units: [] };
  }
  if (!isMap(services.value)) {
    return {
      ok: false,
      message: `line ${lineOf(services.key, lc) ?? 1}: services is not a mapping`,
    };
  }
  const units: DeclaredUnit[] = [];
  for (const pair of services.value.items) {
    if (!isScalar(pair.key) || pair.key.value === null || pair.key.value === undefined) continue;
    const name = String(pair.key.value);
    let image: string | null = null;
    if (isMap(pair.value)) {
      const img = pair.value.items.find((p) => isScalar(p.key) && p.key.value === "image");
      if (img && isScalar(img.value) && img.value.value !== null && img.value.value !== undefined) {
        image = String(img.value.value);
      }
    }
    units.push({ name, image, file, line: lineOf(pair.key, lc) });
  }
  return { ok: true, units };
};
