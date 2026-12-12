// A small name glob (spec 057 R3): `*` matches any run of characters (including `/`), `?` one
// character; everything else is literal. Used by secret mapping and rotation rules.

const cache = new Map<string, RegExp>();

const compile = (pattern: string): RegExp => {
  const hit = cache.get(pattern);
  if (hit) return hit;
  let source = "";
  for (const ch of pattern) {
    if (ch === "*") source += ".*";
    else if (ch === "?") source += ".";
    else source += ch.replace(/[.+^${}()|[\]\\/-]/g, "\\$&");
  }
  const re = new RegExp(`^${source}$`, "s");
  cache.set(pattern, re);
  return re;
};

/** True when `text` matches the whole of `pattern`. */
export const globMatch = (pattern: string, text: string): boolean => compile(pattern).test(text);
