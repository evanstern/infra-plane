// The realm commands (spec 125, D4): `init` writes a starter manifest, `check` runs the start-up
// load and prints every problem, `show` prints the effective configuration with each part's
// source, `migrate` writes the manifest equal to today's variables and files. None of them contacts
// a target; secrets appear as set or missing, never as a value, and never enter a manifest.
import { REALM_MANIFEST_VERSION, REALM_SECTIONS, type RealmView } from "@infra-plane/contracts";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { CONFIG_VARIABLES, ConfigError, type Env, loadConfig } from "./config.js";
import { checkPlugin } from "./plugin-check.js";
import { buildPluginRegistry } from "./plugins-wiring.js";
import { applyRealm, isDeprecatedVariable } from "./realm-layer.js";

export interface RealmIo {
  readonly env: Env;
  readonly read: (path: string) => string;
  /** Writes a new file and fails if it exists. */
  readonly writeNew: (path: string, text: string) => void;
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
}

/** JSON first; a file that is YAML (IP_LLM_FILE may be) parses as YAML. */
const parseJsonOrYaml = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return parseYaml(text);
  }
};

export const REALM_USAGE =
  "usage: realm <init [--out <file>] | check | show | migrate [--out <file>] | plugin-check <name>>";

/** The starter manifest: every section present but commented out, with its docs page. */
export const starterManifest = (): string => {
  const lines = [
    "# infra-plane realm manifest (ADR-0115, docs/adopting.md).",
    "# Set IP_REALM_FILE to this file's path. This file replaces the non-secret IP_* variables and",
    "# IP_*_FILE files: one of them that is still set and also given here stops start-up.",
    "# Secrets never go in this file: pass them as environment variables or *_FILE secret files",
    "# (docs/deploy.md). A secret in the manifest stops start-up. `realm migrate` writes this file",
    "# from an existing deployment's variables and files.",
    "# Editor help: docs/realm.schema.json.",
    "",
    `version: ${REALM_MANIFEST_VERSION}`,
    "",
    "# Non-secret IP_* variables (docs/deploy.md lists them). A list is joined with commas.",
    "settings:",
    "  # The address the browser uses, without a trailing slash.",
    "  # IP_PUBLIC_URL: https://infra-plane.example.internal",
    "  # IP_OIDC_ISSUER: https://id.example.internal",
    "  # IP_OIDC_CLIENT_ID: infra-plane",
    "  # IP_OIDC_GROUPS_CLAIM: groups",
    "  # IP_OIDC_OPERATOR_GROUP: infra-plane-operators",
    "  # IP_OIDC_OPERATOR_SUBJECTS: [subject-one, subject-two]",
    "  # Hypervisor kind: proxmox or fake (fake needs no Proxmox settings).",
    "  # IP_HYPERVISOR: proxmox",
    "  # IP_PVE_URL: https://pve.example.internal:8006",
    "  # IP_PVE_TOKEN_ID: infra-plane@pve!adopt",
    "  # IP_PVE_CA_FILE: /etc/infra-plane/pve-ca.pem   # a mounted certificate; or:",
    "  # IP_PVE_INSECURE_TLS: false",
    "  # How long a plan stays valid, in minutes, and the time zone of schedules (UTC if unset).",
    "  # IP_PLAN_TTL_MINUTES: 30",
    "  # IP_TIMEZONE: UTC",
    "  # Cited Q&A (optional): the model, the Akashic and history sources.",
    "  # IP_LLM_KIND: openai",
    "  # IP_LLM_URL: https://llm.example.internal/v1",
    "  # IP_LLM_MODEL: example-model",
    "  # IP_AKASHIC_URL: https://akashic.example.internal/mcp",
    "  # IP_HISTORY_REPOS: example/infra",
    "  # Backup proof (optional): mount the archive directory read-only first.",
    "  # IP_BACKUP_ARCHIVE_DIR: /srv/backups",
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
  for (const w of view.warnings) lines.push("", `warning: ${w}`);
  return lines;
};

export interface Migration {
  /** The manifest text. */
  readonly text: string;
  /** The variables the manifest now carries: remove them once it is mounted. */
  readonly removable: readonly string[];
  readonly problems: readonly string[];
}

/** Today's non-secret variables and files as one manifest; a secret never enters it. */
export const migrateManifest = (env: Env, read: (path: string) => string): Migration => {
  const settings: Record<string, string> = {};
  const sections: Record<string, unknown> = {};
  const removable: string[] = [];
  const problems: string[] = [];
  const names = [...CONFIG_VARIABLES].sort();
  for (const name of names) {
    const value = env[name];
    if (value === undefined || value === "" || !isDeprecatedVariable(name, CONFIG_VARIABLES)) {
      continue;
    }
    const info = REALM_SECTIONS.find((s) => s.variable === name);
    if (info === undefined) {
      settings[name] = value;
      removable.push(name);
      continue;
    }
    let text: string;
    try {
      text = read(value);
    } catch {
      problems.push(`${name}: ${value}: the file cannot be read`);
      continue;
    }
    if (info.kind === "text") sections[info.section] = text;
    else {
      try {
        sections[info.section] = parseJsonOrYaml(text);
      } catch {
        problems.push(`${name}: ${value}: the file is not valid JSON or YAML`);
        continue;
      }
    }
    removable.push(name);
  }
  const header = [
    "# infra-plane realm manifest written by `realm migrate` (ADR-0115, docs/adopting.md).",
    "# Mount it and set IP_REALM_FILE, then remove the variables `realm migrate` listed.",
    "# Secrets are not in it: keep passing them as environment variables or *_FILE secret files.",
    "",
  ].join("\n");
  const body = stringifyYaml({
    version: REALM_MANIFEST_VERSION,
    ...(Object.keys(settings).length > 0 ? { settings } : {}),
    ...sections,
  });
  return { text: header + body, removable, problems };
};

/**
 * `plugin-check <name>` (spec 126 D7): loads the configuration, then runs the read-only conformance
 * calls against the named plugin and prints pass or fail per tool. Exit 1 on any fail.
 */
export const runPluginCheck = async (name: string | undefined, io: RealmIo): Promise<number> => {
  if (name === undefined || name === "") {
    io.err("realm plugin-check: name the plugin (as listed in IP_PLUGINS_FILE)");
    return 2;
  }
  let loaded: ReturnType<typeof loadConfig>;
  try {
    loaded = loadConfig(io.env, io.read);
  } catch (err) {
    if (err instanceof ConfigError) {
      for (const p of err.problems) io.err(p);
      io.err(`${err.problems.length} problem${err.problems.length === 1 ? "" : "s"}`);
      return 1;
    }
    throw err;
  }
  if (!loaded.plugins.some((p) => p.name === name)) {
    const known = loaded.plugins.map((p) => p.name).join(", ") || "none";
    io.err(
      `realm plugin-check: no plugin "${name}" is configured (configured: ${known}); docs/plugins.md`,
    );
    return 1;
  }
  const client = buildPluginRegistry(loaded.plugins, io.env).client(name);
  const report = await checkPlugin(client);
  for (const r of report.results) io.out(`${r.ok ? "pass" : "FAIL"}  ${r.tool}  ${r.detail}`);
  const failed = report.results.filter((r) => !r.ok).length;
  io.out(
    failed === 0
      ? `ok: plugin ${name} passed ${report.results.length} checks`
      : `${failed} of ${report.results.length} checks failed for plugin ${name}`,
  );
  return failed === 0 ? 0 : 1;
};

export const runRealm = (argv: readonly string[], io: RealmIo): number | Promise<number> => {
  const [command, ...rest] = argv;
  if (command === "plugin-check") return runPluginCheck(rest[0], io);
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
    let loaded: ReturnType<typeof loadConfig>;
    try {
      loaded = loadConfig(io.env, io.read);
    } catch (err) {
      if (err instanceof ConfigError) {
        for (const p of err.problems) io.err(p);
        io.err(`${err.problems.length} problem${err.problems.length === 1 ? "" : "s"}`);
        return 1;
      }
      throw err;
    }
    for (const w of loaded.realm.warnings) io.out(`warning: ${w}`);
    io.out("ok: the configuration loads");
    return 0;
  }
  if (command === "show") {
    const layer = applyRealm(io.env, io.read, CONFIG_VARIABLES);
    for (const l of formatView(layer.view())) io.out(l);
    for (const p of layer.problems) io.err(p);
    return layer.problems.length > 0 ? 1 : 0;
  }
  if (command === "migrate") {
    const i = rest.indexOf("--out");
    const path = i < 0 ? null : (rest[i + 1] ?? "");
    if (path === "") {
      io.err("realm migrate: --out needs a file name");
      return 2;
    }
    const m = migrateManifest(io.env, io.read);
    if (m.problems.length > 0) {
      for (const p of m.problems) io.err(p);
      io.err("realm migrate: nothing was written");
      return 1;
    }
    // The list goes to stderr when the manifest itself goes to stdout.
    const say = path === null ? io.err : io.out;
    if (path === null) io.out(m.text);
    else {
      try {
        io.writeNew(path, m.text);
      } catch {
        io.err(`realm migrate: ${path} already exists or cannot be written; it was not changed`);
        return 1;
      }
      io.out(`wrote ${path}`);
    }
    if (m.removable.length === 0) {
      say("no non-secret variables or files are set: nothing to remove");
      return 0;
    }
    say(
      `once the manifest is mounted and IP_REALM_FILE names it, remove these ${m.removable.length} variables (a variable still set that the manifest also sets stops start-up):`,
    );
    for (const name of m.removable) say(`  ${name}`);
    say("keep secrets, IP_REALM_FILE, IP_CATALOG_FILE and IP_PVE_CA_FILE as they are.");
    return 0;
  }
  io.err(REALM_USAGE);
  return 2;
};
