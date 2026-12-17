// guard-heuristic (spec 173 D2): deterministic rules over untrusted text. Imperative instructions
// aimed at an assistant inside data, hidden Unicode, markup that hides text, URLs that carry query
// data to unknown hosts, long base64 runs, and requests for secrets. The rules are data: a JSON file
// in this package, and an operator file (`IP_GUARD_RULES_FILE`) may add rules of its own. It never
// grants anything; a verdict only adds friction. It reads no network and holds no state.
import type {
  GuardPort,
  GuardReason,
  GuardRequest,
  GuardSpan,
  GuardStage,
  GuardVerdict,
} from "@infra-plane/core";
import defaultRules from "./default-rules.json" with { type: "json" };

export interface RulePattern {
  readonly regex: string;
  readonly flags?: string;
}

export interface Rule {
  readonly id: string;
  /** The reason code a match reports. */
  readonly code: string;
  readonly decision: "flag" | "block";
  readonly message: string;
  /** Stages the rule applies to; absent means all four. */
  readonly stages?: readonly GuardStage[];
  /** `regex` (default) matches `patterns`; `url-query` finds URLs that carry query data. */
  readonly kind?: "regex" | "url-query";
  readonly patterns?: readonly RulePattern[];
  readonly minQueryChars?: number;
}

export interface RuleFile {
  readonly schema: 1;
  readonly rules: readonly Rule[];
}

export class RuleFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RuleFileError";
  }
}

const STAGES: readonly string[] = ["input", "tool_result", "output", "memory"];
const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/** Parses and validates a rule file (the built-in one or an operator's); throws `RuleFileError`. */
export const parseRuleFile = (value: unknown, where = "rule file"): RuleFile => {
  if (!isObject(value) || value.schema !== 1 || !Array.isArray(value.rules)) {
    throw new RuleFileError(`${where}: expected {"schema": 1, "rules": [...]}`);
  }
  const ids = new Set<string>();
  const rules: Rule[] = value.rules.map((raw, i) => {
    const at = `${where}: rules[${i}]`;
    if (!isObject(raw)) throw new RuleFileError(`${at} must be an object`);
    const str = (k: string): string => {
      const v = raw[k];
      if (typeof v !== "string" || v === "") throw new RuleFileError(`${at}.${k} must be a string`);
      return v;
    };
    const id = str("id");
    if (ids.has(id)) throw new RuleFileError(`${at}: duplicate id ${id}`);
    ids.add(id);
    const decision = raw.decision;
    if (decision !== "flag" && decision !== "block") {
      throw new RuleFileError(`${at}.decision must be "flag" or "block"`);
    }
    const kind = raw.kind ?? "regex";
    if (kind !== "regex" && kind !== "url-query") {
      throw new RuleFileError(`${at}.kind must be "regex" or "url-query"`);
    }
    let stages: GuardStage[] | undefined;
    if (raw.stages !== undefined) {
      if (!Array.isArray(raw.stages) || raw.stages.some((s) => !STAGES.includes(String(s)))) {
        throw new RuleFileError(`${at}.stages must list input, tool_result, output or memory`);
      }
      stages = raw.stages as GuardStage[];
    }
    const patterns: RulePattern[] = [];
    if (kind === "regex") {
      if (!Array.isArray(raw.patterns) || raw.patterns.length === 0) {
        throw new RuleFileError(`${at}.patterns must list at least one pattern`);
      }
      raw.patterns.forEach((p, j) => {
        if (!isObject(p) || typeof p.regex !== "string") {
          throw new RuleFileError(`${at}.patterns[${j}].regex must be a string`);
        }
        const flags = typeof p.flags === "string" ? p.flags : "";
        try {
          new RegExp(p.regex, flags);
        } catch {
          throw new RuleFileError(`${at}.patterns[${j}] is not a valid regular expression`);
        }
        patterns.push({ regex: p.regex, ...(flags === "" ? {} : { flags }) });
      });
    }
    const minQueryChars = raw.minQueryChars;
    if (
      minQueryChars !== undefined &&
      (typeof minQueryChars !== "number" || !Number.isInteger(minQueryChars) || minQueryChars < 1)
    ) {
      throw new RuleFileError(`${at}.minQueryChars must be a positive integer`);
    }
    return {
      id,
      code: str("code"),
      decision,
      message: str("message"),
      kind,
      ...(stages ? { stages } : {}),
      ...(kind === "regex" ? { patterns } : {}),
      ...(typeof minQueryChars === "number" ? { minQueryChars } : {}),
    };
  });
  return { schema: 1, rules };
};

/** The rules this package ships. */
export const DEFAULT_RULES: RuleFile = parseRuleFile(defaultRules, "default rules");

export interface HeuristicGuardOptions {
  /** Rules added to the defaults (an operator's file, parsed). Ids must not repeat a default's. */
  readonly extraRules?: RuleFile;
  /** Hosts whose URLs may carry query data without a flag (the deployment's own services). */
  readonly knownHosts?: readonly string[];
  readonly clock?: () => number;
}

const MAX_SPANS_PER_RULE = 20;
const URL_RE = /https?:\/\/[^\s)"'<>\]]+/gi;

const hostKnown = (host: string, known: readonly string[]): boolean =>
  known.some((k) => host === k || host.endsWith(`.${k}`));

const compile = (rule: Rule): RegExp[] =>
  (rule.patterns ?? []).map((p) => {
    const flags = p.flags ?? "";
    return new RegExp(p.regex, flags.includes("g") ? flags : `${flags}g`);
  });

/** Merges an operator's rule file over the defaults; a repeated id is an error. */
export const mergeRules = (base: RuleFile, extra?: RuleFile): RuleFile => {
  if (!extra) return base;
  const ids = new Set(base.rules.map((r) => r.id));
  for (const r of extra.rules) {
    if (ids.has(r.id)) throw new RuleFileError(`rule id ${r.id} is already defined`);
  }
  return { schema: 1, rules: [...base.rules, ...extra.rules] };
};

export const createHeuristicGuard = (options: HeuristicGuardOptions = {}): GuardPort => {
  const rules = mergeRules(DEFAULT_RULES, options.extraRules).rules;
  const compiled = new Map(rules.map((r) => [r.id, compile(r)]));
  const known = (options.knownHosts ?? []).map((h) => h.toLowerCase());
  const now = options.clock ?? (() => performance.now());
  return {
    async check(req: GuardRequest): Promise<GuardVerdict> {
      const started = now();
      const spans: GuardSpan[] = [];
      const reasons = new Map<string, GuardReason>();
      let decision: GuardVerdict["decision"] = "pass";
      const hit = (rule: Rule, found: GuardSpan[]): void => {
        if (found.length === 0) return;
        spans.push(...found.slice(0, MAX_SPANS_PER_RULE));
        if (!reasons.has(rule.code))
          reasons.set(rule.code, { code: rule.code, message: rule.message });
        if (rule.decision === "block") decision = "block";
        else if (decision === "pass") decision = "flag";
      };
      for (const rule of rules) {
        if (rule.stages && !rule.stages.includes(req.stage)) continue;
        const found: GuardSpan[] = [];
        if (rule.kind === "url-query") {
          const min = rule.minQueryChars ?? 24;
          for (const m of req.text.matchAll(URL_RE)) {
            let u: URL;
            try {
              u = new URL(m[0]);
            } catch {
              continue;
            }
            if (u.search.length - 1 < min || hostKnown(u.hostname.toLowerCase(), known)) continue;
            found.push({ start: m.index, end: m.index + m[0].length, code: rule.code });
            if (found.length >= MAX_SPANS_PER_RULE) break;
          }
        } else {
          for (const re of compiled.get(rule.id) ?? []) {
            re.lastIndex = 0;
            for (const m of req.text.matchAll(re)) {
              if (m[0] === "") continue;
              found.push({ start: m.index, end: m.index + m[0].length, code: rule.code });
              if (found.length >= MAX_SPANS_PER_RULE) break;
            }
          }
        }
        hit(rule, found);
      }
      spans.sort((a, b) => a.start - b.start || a.end - b.end);
      return {
        decision,
        reasons: [...reasons.values()],
        spans,
        adapter: "heuristic",
        ms: Math.max(0, now() - started),
      };
    },
  };
};
