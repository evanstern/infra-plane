// Secret-shape scan for text an agent wants to commit (spec 117 D5). `redact.ts` holds the
// patterns infra-plane scrubs from logs (a PVE token, a bearer header, its own agent keys); this
// set takes those shapes and adds the ones a repository file leaks: private-key blocks, GitHub and
// AWS tokens, and `password:`/`token:` assignments with a literal value.
//
// A finding names a line number and a shape name, never the matched text: the refusal must not
// carry the secret into an audit entry, a chat or a model's context.

export interface SecretShape {
  readonly name: string;
  readonly pattern: RegExp;
}

/** A literal value is not a placeholder: no variable reference, template, or empty/short value. */
const LITERAL = `["']?(?![\\s"'$<{%\\[])[^\\s"']{6,}`;

export const SECRET_SHAPES: readonly SecretShape[] = [
  { name: "private key block", pattern: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/ },
  {
    name: "GitHub token",
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/,
  },
  { name: "AWS access key", pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { name: "infra-plane agent key", pattern: /\bipk_[A-Za-z0-9]{8}_[A-Za-z0-9]{32}\b/ },
  { name: "Proxmox API token", pattern: /PVEAPIToken=[^\s"']{8,}/i },
  { name: "bearer credential", pattern: /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}/ },
  {
    name: "credential assignment",
    pattern: new RegExp(
      `\\b[\\w.-]*(?:password|passwd|secret|token|api[_-]?key)[\\w.-]*["']?\\s*[:=]\\s*${LITERAL}`,
      "i",
    ),
  },
];

export interface SecretFinding {
  /** 1-based line of the match. */
  readonly line: number;
  /** The shape's name, for example "GitHub token". */
  readonly shape: string;
}

/** The first line of `text` matching a secret shape, or null. Never returns matched text. */
export const findSecret = (text: string): SecretFinding | null => {
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    for (const s of SECRET_SHAPES) {
      if (s.pattern.test(line)) return { line: i + 1, shape: s.name };
    }
  }
  return null;
};
