// Reads the units of one compose file (spec 056 R2): `services:` keys are the units and each
// `image:` is the reference as written, variables unresolved. Uses the `yaml` package with pretty
// errors so a bad file is reported with its line.

import type { DeclaredSecretRef, DeclaredUnit } from "@infra-plane/core";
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

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** True when a value is written in the file: not empty and not an interpolation. */
const isLiteral = (v: unknown): boolean => {
  if (v === null || v === undefined) return false;
  const text = String(v);
  return text.length > 0 && !text.includes("$");
};

/**
 * The names a compose service uses to get secrets (spec 057, R2): environment keys (list and map
 * forms), env_file paths, `secrets:` names and volume targets. Values are never copied; only
 * whether an environment entry holds a literal. Every environment key is listed; the stack-refs
 * adapter filters by its configured patterns.
 */
const secretRefsOf = (service: Record<string, unknown>): DeclaredSecretRef[] => {
  const out: DeclaredSecretRef[] = [];
  const env = service.environment;
  if (Array.isArray(env)) {
    for (const item of env) {
      if (typeof item !== "string") continue;
      const eq = item.indexOf("=");
      const name = eq === -1 ? item : item.slice(0, eq);
      if (name.length === 0) continue;
      out.push({
        name,
        via: "env",
        inlineValue: eq !== -1 && isLiteral(item.slice(eq + 1)),
        from: null,
      });
    }
  } else if (isObject(env)) {
    for (const [name, value] of Object.entries(env)) {
      out.push({ name, via: "env", inlineValue: isLiteral(value), from: null });
    }
  }
  const files = service.env_file;
  const fileList = Array.isArray(files) ? files : files === undefined ? [] : [files];
  for (const f of fileList) {
    const path = typeof f === "string" ? f : isObject(f) ? f.path : undefined;
    if (typeof path === "string" && path.length > 0) {
      out.push({ name: path, via: "env-file", inlineValue: false, from: null });
    }
  }
  if (Array.isArray(service.secrets)) {
    for (const item of service.secrets) {
      const name = typeof item === "string" ? item : isObject(item) ? item.source : undefined;
      if (typeof name === "string" && name.length > 0) {
        out.push({ name, via: "compose-secret", inlineValue: false, from: null });
      }
    }
  }
  if (Array.isArray(service.volumes)) {
    for (const item of service.volumes) {
      let source: string | null = null;
      let target: string | null = null;
      if (typeof item === "string") {
        const parts = item.split(":");
        if (parts.length >= 2) {
          source = parts[0] ?? null;
          target = parts[1] ?? null;
        }
      } else if (isObject(item)) {
        source = typeof item.source === "string" ? item.source : null;
        target = typeof item.target === "string" ? item.target : null;
      }
      if (target === null || target.length === 0) continue;
      const path = source !== null && /^(\/|\.|~)/.test(source) ? source : null;
      // Only bind mounts (a host path) can hold a secret file; named volumes are not listed.
      if (path !== null) out.push({ name: target, via: "mount", inlineValue: false, from: path });
    }
  }
  return out;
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
    let secretRefs: DeclaredSecretRef[] = [];
    if (isMap(pair.value)) {
      const plain: unknown = pair.value.toJSON();
      if (isObject(plain)) secretRefs = secretRefsOf(plain);
      const img = pair.value.items.find((p) => isScalar(p.key) && p.key.value === "image");
      if (img && isScalar(img.value) && img.value.value !== null && img.value.value !== undefined) {
        image = String(img.value.value);
      }
    }
    units.push({
      name,
      image,
      file,
      line: lineOf(pair.key, lc),
      ...(secretRefs.length > 0 ? { secretRefs } : {}),
    });
  }
  return { ok: true, units };
};
