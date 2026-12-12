// The layout manifest's path patterns (spec 056): `services/{host}/{stack}/compose.yaml`. A pattern
// is a relative path of segments. `{host}` and `{stack}` capture one path segment each (at most once
// per pattern, inside a segment with other text if need be); `*` matches any run of characters
// within a segment. Nothing else is special, so no repository shape is assumed.
import { PortError } from "@infra-plane/core";

export interface CompiledPattern {
  readonly source: string;
  readonly segments: readonly {
    readonly regex: RegExp;
    /** True when the segment has no placeholder or wildcard: it is matched by equality. */
    readonly literal: string | null;
  }[];
  readonly hasHost: boolean;
}

const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const TOKEN = /\{host\}|\{stack\}|\*/g;

export const compilePattern = (source: string, hasFixedHost: boolean): CompiledPattern => {
  const invalid = (why: string): PortError =>
    new PortError("Invalid", `pattern "${source}": ${why}`);
  if (source.trim() === "") throw invalid("is empty");
  if (source.startsWith("/") || /^[A-Za-z]:/.test(source)) throw invalid("must be relative");
  const raw = source.split("/");
  if (raw.some((s) => s === "")) throw invalid("has an empty path segment");
  if (raw.some((s) => s === "." || s === "..")) throw invalid('must not contain "." or ".."');
  if (/[{}]/.test(source.replace(TOKEN, ""))) {
    throw invalid("uses a placeholder other than {host}, {stack}");
  }
  const count = (t: string) => source.split(t).length - 1;
  if (count("{stack}") !== 1) throw invalid("must contain {stack} exactly once");
  if (count("{host}") > 1) throw invalid("must contain {host} at most once");
  const hasHost = count("{host}") === 1;
  if (!hasHost && !hasFixedHost) {
    throw invalid("has no {host}; add it, or set the source's host");
  }
  const segments = raw.map((seg) => {
    let pattern = "";
    let last = 0;
    let literal = true;
    for (const m of seg.matchAll(TOKEN)) {
      pattern += escapeRegex(seg.slice(last, m.index));
      last = (m.index ?? 0) + m[0].length;
      literal = false;
      pattern +=
        m[0] === "{host}" ? "(?<host>[^/]+?)" : m[0] === "{stack}" ? "(?<stack>[^/]+?)" : "[^/]*";
    }
    pattern += escapeRegex(seg.slice(last));
    return { regex: new RegExp(`^${pattern}$`), literal: literal ? seg : null };
  });
  return { source, segments, hasHost };
};
