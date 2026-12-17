const SECRET_KEYS = new Set([
  "password",
  "passwd",
  "secret",
  "token",
  "apikey",
  "api_key",
  "authorization",
  "cookie",
  "key",
  "clientsecret",
  "private",
]);

/** The rule `redact` applies to a field name: true when its value must never be shown or reused. */
export const isSecretKey = (key: string): boolean => SECRET_KEYS.has(key.toLowerCase());

const isPlainObject = (v: object): boolean => {
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

const walk = (value: unknown, path: Set<object>): unknown => {
  if (value === null || typeof value !== "object") return value;
  if (path.has(value)) return "[cycle]";
  if (!Array.isArray(value) && !isPlainObject(value)) return String(value);
  path.add(value);
  let out: unknown;
  if (Array.isArray(value)) {
    out = value.map((item) => walk(item, path));
  } else {
    const copy: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      copy[k] = isSecretKey(k) ? "[redacted]" : walk(v, path);
    }
    out = copy;
  }
  path.delete(value);
  return out;
};

/** Deep copy with secret-keyed values replaced by "[redacted]". */
export const redact = (value: unknown): unknown => walk(value, new Set());

const SECRET_PATTERNS: readonly RegExp[] = [
  /PVEAPIToken=[^\s"']+/gi,
  /\bBearer\s+[A-Za-z0-9._~+/=-]+/g,
  /\bipk_[A-Za-z0-9]+_[A-Za-z0-9]+/g,
  /\b(password|secret|token)=[^\s&"']+/gi,
];

/** Free text (hypervisor messages, task logs) with credential-shaped substrings replaced. */
export const redactSecrets = (text: string): string =>
  SECRET_PATTERNS.reduce((t, re) => t.replace(re, "[redacted]"), text);
