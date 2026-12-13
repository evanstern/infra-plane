// The realm layer (spec 125, ADR-0115): turns an adopter manifest into the inputs `loadConfig`
// already reads. The manifest's `settings` fill unset variables; each section becomes a virtual
// file `realm:<section>` that the existing `read` resolves, and the section's `IP_*_FILE` variable
// is pointed at it. The manifest replaces the non-secret variables and files (ADR-0115): one that
// is still set and covers a setting or section the manifest also sets is a start-up problem naming
// both; one the manifest does not cover keeps loading as a deprecated fallback and is listed in one
// warning. No feature loader knows the manifest exists.
import {
  isRealmSecretVariable,
  REALM_SECTIONS,
  type RealmSectionInfo,
  type RealmView,
  realmKeyToVariableStem,
  realmManifestSchema,
} from "@infra-plane/contracts";
import { parse as parseYaml } from "yaml";

type Env = Readonly<Record<string, string | undefined>>;
type Read = (path: string) => string;

export const REALM_VARIABLE = "IP_REALM_FILE";
const VIRTUAL = "realm:";

export interface RealmLayer {
  /** The environment the loader should read: manifest settings fill unset variables. */
  readonly env: Env;
  /** Resolves `realm:<section>` to the section's content and everything else through `read`. */
  readonly read: Read;
  /** Problems found in the manifest itself, named by manifest path and section. */
  readonly problems: readonly string[];
  /** The manifest path, or null when there is none. */
  readonly manifest: string | null;
  /** Rewrites a loader problem that names a virtual file to name the manifest instead. */
  readonly rename: (problem: string) => string;
  /** Where each setting and section came from; computed against the original environment. */
  readonly view: () => RealmView;
}

/** Variables that stay variables: never in a migrated manifest and never deprecated. */
const NOT_DEPRECATED = new Set(["IP_REALM_FILE", "IP_CATALOG_FILE", "IP_PVE_CA_FILE"]);

/**
 * True for a variable the manifest replaces: one the configuration reads, that is not a secret and
 * is not one of the three that stay variables (the manifest path, the catalog store, a CA path).
 */
export const isDeprecatedVariable = (name: string, known: readonly string[]): boolean =>
  /^IP_/.test(name) &&
  known.includes(name) &&
  !NOT_DEPRECATED.has(name) &&
  !isRealmSecretVariable(name);

/** Where a deprecated variable belongs in the manifest: its section, or `settings.<name>`. */
export const manifestTarget = (name: string): string => {
  const section = REALM_SECTIONS.find((s) => s.variable === name);
  return section !== undefined ? section.section : `settings.${name}`;
};

const set = (v: string | undefined): v is string => v !== undefined && v !== "";

const settingToString = (v: string | number | boolean | readonly (string | number)[]): string =>
  Array.isArray(v) ? v.join(",") : String(v);

/** `drills` and a sub-path become `drills.0.subject`; an empty rest stays the section alone. */
const sectionPath = (section: string, rest: string): string =>
  rest === "" ? section : `${section}.${rest}`;

export const applyRealm = (env: Env, read: Read, knownVariables: readonly string[]): RealmLayer => {
  const manifest = set(env[REALM_VARIABLE]) ? (env[REALM_VARIABLE] as string) : null;
  const deprecated = knownVariables.filter(
    (n) => isDeprecatedVariable(n, knownVariables) && set(env[n]),
  );
  const warnings =
    deprecated.length === 0
      ? []
      : [
          `deprecated: ${deprecated.length} non-secret IP_* variable${deprecated.length === 1 ? "" : "s"} still configure this deployment; move each into the realm manifest (${deprecated.map((n) => `${n} -> ${manifestTarget(n)}`).join(", ")}); \`realm migrate\` writes the manifest for you (docs/adopting.md)`,
        ];
  const noRealm = (problems: readonly string[], merged: Env): RealmLayer => ({
    env: merged,
    read,
    problems,
    manifest,
    rename: (p) => p,
    view: () => buildView(env, merged, manifest, new Set(), new Set(), knownVariables, warnings),
  });
  if (manifest === null) return noRealm([], env);

  const at = `${REALM_VARIABLE}: ${manifest}`;
  let raw: unknown;
  try {
    raw = parseYaml(read(manifest));
  } catch (err) {
    const why =
      err instanceof Error && err.name.startsWith("YAML") ? "is not valid YAML" : "cannot be read";
    return noRealm([`${at}: the file ${why}`], env);
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return noRealm([`${at}: must be a mapping with version, settings and sections`], env);
  }

  const problems: string[] = [];
  const obj = raw as Record<string, unknown>;
  const known = new Set(REALM_SECTIONS.map((s) => s.section));

  // Top-level keys, with a secret-shaped key refused by name before the generic unknown-key error.
  for (const key of Object.keys(obj)) {
    if (key === "version" || key === "settings" || known.has(key)) continue;
    const stem = realmKeyToVariableStem(key);
    if (isRealmSecretVariable(stem) || isRealmSecretVariable(`${stem}_FILE`)) {
      problems.push(`${at}: ${key}: refused, secrets never go in the manifest (${stem})`);
    } else problems.push(`${at}: ${key}: unknown key`);
  }
  if (obj.version !== 1) problems.push(`${at}: version: must be 1`);

  const settings: Record<string, string> = {};
  const rawSettings = obj.settings;
  if (rawSettings !== undefined && rawSettings !== null) {
    if (typeof rawSettings !== "object" || Array.isArray(rawSettings)) {
      problems.push(`${at}: settings: must be a mapping of IP_* variable names to values`);
    } else {
      // The schema checks each name and value shape; the per-name rules below name the variable.
      const parsed = realmManifestSchema.shape.settings.safeParse(rawSettings);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          if (issue.code === "invalid_key") continue; // named below, per variable
          const where = issue.path.map(String).join(".");
          problems.push(`${at}: settings${where ? `.${where}` : ""}: ${issue.message}`);
        }
      }
      for (const [name, value] of Object.entries(rawSettings as Record<string, unknown>)) {
        if (name === REALM_VARIABLE) {
          problems.push(`${at}: settings.${name}: the manifest cannot name itself`);
        } else if (isRealmSecretVariable(name)) {
          problems.push(
            `${at}: settings.${name}: refused, secrets never go in the manifest; set ${name} or ${name.replace(/_FILE$/, "")}_FILE in the environment`,
          );
        } else if (
          REALM_SECTIONS.some((s) => s.variable === name) &&
          obj[sectionOf(name)] !== undefined
        ) {
          problems.push(
            `${at}: settings.${name}: also given as the section ${sectionOf(name)}; use one`,
          );
        } else if (!knownVariables.includes(name)) {
          problems.push(
            `${at}: settings.${name}: not a variable infra-plane reads (docs/deploy.md)`,
          );
        } else if (/^IP_[A-Z0-9_]+$/.test(name)) {
          if (
            typeof value === "string" ||
            typeof value === "number" ||
            typeof value === "boolean" ||
            Array.isArray(value)
          ) {
            settings[name] = settingToString(value as string | number | boolean);
          }
        }
      }
    }
  }

  // Sections: a defined one replaces the file named by its variable. A still-set file variable is
  // a clash and stops start-up, naming both.
  const clash = (variable: string, target: string): string =>
    `${variable} is set and ${at}: ${target} is present; remove one`;
  const sections = new Map<string, string>();
  const fromRealm = new Set<string>();
  const merged: Record<string, string | undefined> = { ...env };
  for (const info of REALM_SECTIONS) {
    const value = obj[info.section];
    if (value === undefined || value === null) continue;
    if (info.kind === "text" ? typeof value !== "string" : typeof value !== "object") {
      problems.push(
        `${at}: ${info.section}: must be ${info.kind === "text" ? "text" : "a mapping or list"} (see ${info.doc})`,
      );
      continue;
    }
    if (set(env[info.variable])) {
      problems.push(clash(info.variable, info.section));
      continue;
    }
    sections.set(info.section, info.kind === "text" ? (value as string) : JSON.stringify(value));
    merged[info.variable] = `${VIRTUAL}${info.section}`;
    fromRealm.add(info.variable);
  }
  const settingNames = new Set<string>();
  for (const [name, value] of Object.entries(settings)) {
    if (set(env[name])) {
      if (isDeprecatedVariable(name, knownVariables)) {
        problems.push(clash(name, `settings.${name}`));
      }
      continue; // a variable that stays a variable keeps its environment value
    }
    if (fromRealm.has(name)) continue;
    merged[name] = value;
    settingNames.add(name);
  }

  const layerRead: Read = (path) => {
    if (path.startsWith(VIRTUAL)) {
      const text = sections.get(path.slice(VIRTUAL.length));
      if (text !== undefined) return text;
    }
    return read(path);
  };

  const rename = (problem: string): string =>
    problem
      .replace(
        /^(IP_[A-Z0-9_]+_FILE): realm:([A-Za-z]+): (?:([A-Za-z0-9_.[\]"-]+): )?/,
        (_m, _v: string, section: string, where: string | undefined) =>
          `${REALM_VARIABLE}: ${manifest}: ${sectionPath(section, where ?? "")}: `,
      )
      .replace(/realm:([A-Za-z]+)/g, (_m, section: string) => `${manifest} (${section})`);

  return {
    env: merged,
    read: layerRead,
    problems,
    manifest,
    rename,
    view: () => buildView(env, merged, manifest, fromRealm, settingNames, knownVariables, warnings),
  };
};

const sectionOf = (variable: string): string =>
  REALM_SECTIONS.find((s) => s.variable === variable)?.section ?? "";

/** The effective view: where each variable and section came from; secrets by presence only. */
const buildView = (
  env: Env,
  merged: Env,
  manifest: string | null,
  sectionVars: ReadonlySet<string>,
  settingVars: ReadonlySet<string>,
  known: readonly string[],
  warnings: readonly string[],
): RealmView => {
  const sectionVariables = new Set(REALM_SECTIONS.map((s) => s.variable));
  const names = [...new Set([...known, REALM_VARIABLE])]
    .filter((n) => /^IP_/.test(n) && !sectionVariables.has(n))
    .sort();
  const variables = names.map((name) => {
    if (isRealmSecretVariable(name)) {
      const bare = name.replace(/_FILE$/, "");
      const present = set(env[bare]) || set(env[`${bare}_FILE`]);
      return {
        name,
        source: present ? ("env" as const) : ("default" as const),
        secret: true,
        state: present ? ("set" as const) : ("missing" as const),
      };
    }
    if (set(env[name])) {
      const source = isDeprecatedVariable(name, known) ? "env (deprecated)" : "env";
      return {
        name,
        source: source as "env" | "env (deprecated)",
        secret: false,
        value: env[name],
      };
    }
    if (settingVars.has(name)) {
      return { name, source: "realm" as const, secret: false, value: merged[name] };
    }
    return { name, source: "default" as const, secret: false };
  });
  return {
    manifest,
    warnings: [...warnings],
    variables,
    sections: REALM_SECTIONS.map((s: RealmSectionInfo) => ({
      section: s.section,
      variable: s.variable,
      source: sectionVars.has(s.variable)
        ? ("realm" as const)
        : set(env[s.variable])
          ? ("env (deprecated)" as const)
          : ("default" as const),
      description: s.description,
      doc: s.doc,
    })),
  };
};
