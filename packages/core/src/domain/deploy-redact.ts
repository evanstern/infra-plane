// Redaction for deploys (spec 058, FR-006). Runner output, previews and diffs are redacted before
// they are streamed, stored or shown to a model: configured patterns and the value of every env var
// a runner was given become `***`. Compose text also loses the literal value of any secret-named
// assignment, because a declared file can hold a value inline.

/** What a redacted span becomes. */
export const DEPLOY_REDACTED = "***";

/** Values shorter than this are not treated as secrets (a one-character value would shred output). */
export const MIN_REDACT_VALUE_LENGTH = 4;

export type DeployRedactor = (text: string) => string;

export interface DeployRedactorOptions {
  /** Regular expression sources; every match is replaced. Case-sensitive unless the flag says so. */
  readonly patterns?: readonly string[];
  /** Exact secret values (for example the values of the env vars a runner was given). */
  readonly values?: readonly string[];
}

const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Builds a redactor. A pattern that is not a valid regular expression throws `Error` naming it, so
 * a bad config fails at start-up and never silently leaves a secret in a log.
 */
export const createDeployRedactor = (opts: DeployRedactorOptions = {}): DeployRedactor => {
  const regexes: RegExp[] = [];
  for (const source of opts.patterns ?? []) {
    try {
      regexes.push(new RegExp(source, "g"));
    } catch {
      throw new Error(`redact pattern ${JSON.stringify(source)} is not a valid regular expression`);
    }
  }
  const values = [...new Set(opts.values ?? [])]
    .filter((v) => v.length >= MIN_REDACT_VALUE_LENGTH)
    .sort((a, b) => b.length - a.length);
  if (values.length > 0) regexes.push(new RegExp(values.map(escapeRegex).join("|"), "g"));
  return (text) => regexes.reduce((t, re) => t.replace(re, DEPLOY_REDACTED), text);
};

const SECRET_NAME = /pass(?:word|wd)?|secret|token|api[_-]?key|private[_-]?key|credential|auth/i;

/**
 * `KEY: value`, `KEY=value` and `- KEY=value` lines whose key names a secret keep the key and lose a
 * literal value. An interpolation (`${DB_PASSWORD}`, `$DB_PASSWORD`) is a reference, not a value.
 */
const ASSIGNMENT = /^(\s*(?:-\s+)?["']?[\w.-]*["']?\s*[:=]\s*)(.+?)\s*$/;

export const redactSecretAssignments = (text: string): string =>
  text
    .split("\n")
    .map((line) => {
      // A diff line keeps its marker in front of the key.
      const marker = /^[+-](?![+-]{2})/.test(line) ? line[0] : "";
      const body = marker ? line.slice(1) : line;
      const m = ASSIGNMENT.exec(body);
      if (!m) return line;
      const [, head = "", value = ""] = m;
      const key = head.replace(/^\s*(?:-\s+)?/, "").replace(/\s*[:=]\s*$/, "");
      if (!SECRET_NAME.test(key)) return line;
      if (value.startsWith("$") || value.startsWith("*") || value === DEPLOY_REDACTED) return line;
      return `${marker}${head}${DEPLOY_REDACTED}`;
    })
    .join("\n");
