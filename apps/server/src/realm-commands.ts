// The realm commands (spec 125, D4): `init` writes a starter manifest, `check` runs the start-up
// load and prints every problem, `show` prints the effective configuration with each part's
// source. None of them contacts a target; secrets appear as set or missing, never as a value.
import { REALM_MANIFEST_VERSION, REALM_SECTIONS, type RealmView } from "@infra-plane/contracts";
import { CONFIG_VARIABLES, ConfigError, type Env, loadConfig } from "./config.js";
import { applyRealm } from "./realm-layer.js";

export interface RealmIo {
  readonly env: Env;
  readonly read: (path: string) => string;
  /** Writes a new file and fails if it exists. */
  readonly writeNew: (path: string, text: string) => void;
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
}

export const REALM_USAGE = "usage: realm <init [--out <file>] | check | show>";

/** The starter manifest: every section present but commented out, with its docs page. */
export const starterManifest = (): string => {
  const lines = [
    "# infra-plane realm manifest (ADR-0115, docs/adopting.md).",
    "# Set IP_REALM_FILE to this file's path. The process environment wins over anything here.",
    "# Secrets never go in this file: pass them as environment variables or *_FILE secret files",
    "# (docs/deploy.md). A secret in the manifest stops start-up.",
    "# Editor help: docs/realm.schema.json.",
    "",
    `version: ${REALM_MANIFEST_VERSION}`,
    "",
    "# Non-secret IP_* variables (docs/deploy.md lists them). A list is joined with commas.",
    "settings:",
    "  # IP_TIMEZONE: UTC",
    "  # IP_OIDC_OPERATOR_SUBJECTS: [subject-one, subject-two]",
    "  # IP_HYPERVISOR: proxmox",
    "  # IP_PVE_URL: https://pve.example.internal:8006",
    "",
  ];
  for (const s of REALM_SECTIONS) {
    lines.push(`# ${s.description} Format: ${s.doc}. Replaces ${s.variable}.`);
    lines.push(`# ${s.section}:`);
    lines.push("");
  }
  return lines.join("\n");
};

/** The effective view as text lines: sections, then variables; secrets by presence only. */
export const formatView = (view: RealmView): string[] => {
  const lines = [`manifest: ${view.manifest ?? "(none)"}`, "", "sections:"];
  for (const s of view.sections)
    lines.push(`  ${s.section}: ${s.source} (${s.variable}, ${s.doc})`);
  lines.push("", "variables:");
  for (const v of view.variables) {
    if (v.secret) lines.push(`  ${v.name}: ${v.state ?? "missing"}`);
    else if (v.source === "default") lines.push(`  ${v.name}: (default)`);
    else lines.push(`  ${v.name}: ${v.value ?? ""} (${v.source})`);
  }
  return lines;
};

export const runRealm = (argv: readonly string[], io: RealmIo): number => {
  const [command, ...rest] = argv;
  if (command === "init") {
    const i = rest.indexOf("--out");
    const text = starterManifest();
    if (i < 0) {
      io.out(text);
      return 0;
    }
    const path = rest[i + 1];
    if (path === undefined || path === "") {
      io.err("realm init: --out needs a file name");
      return 2;
    }
    try {
      io.writeNew(path, text);
    } catch {
      io.err(`realm init: ${path} already exists or cannot be written; it was not changed`);
      return 1;
    }
    io.out(`wrote ${path}`);
    return 0;
  }
  if (command === "check") {
    try {
      loadConfig(io.env, io.read);
    } catch (err) {
      if (err instanceof ConfigError) {
        for (const p of err.problems) io.err(p);
        io.err(`${err.problems.length} problem${err.problems.length === 1 ? "" : "s"}`);
        return 1;
      }
      throw err;
    }
    io.out("ok: the configuration loads");
    return 0;
  }
  if (command === "show") {
    const layer = applyRealm(io.env, io.read, CONFIG_VARIABLES);
    for (const l of formatView(layer.view())) io.out(l);
    for (const p of layer.problems) io.err(p);
    return layer.problems.length > 0 ? 1 : 0;
  }
  io.err(REALM_USAGE);
  return 2;
};
