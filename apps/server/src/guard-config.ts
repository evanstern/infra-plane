// The guard's configuration (spec 173 D3, D4): `IP_GUARD` names the adapters in order, empty or
// unset means no guard. Each adapter has its own keys. Every problem names the variable and ends
// with the help page, so a bad value fails at start-up with where to look. Nothing here is on by
// assumption: a deployment chooses its adapters.
import { GUARD_FAIL_MODES, type GuardFailMode, type GuardStage } from "@infra-plane/contracts";
import { parseRuleFile, type RuleFile, RuleFileError } from "@infra-plane/guard-heuristic";
import { z } from "zod";

export const GUARD_DOCS_PAGE = "docs/help/guard.md";

export const GUARD_ADAPTER_IDS = ["heuristic", "http-classifier", "llm-judge", "fake"] as const;
export type GuardAdapterId = (typeof GUARD_ADAPTER_IDS)[number];

const optional = z.string().trim().min(1).optional();
const failMode = z.enum(GUARD_FAIL_MODES, { error: "must be open or closed" }).optional();
const fraction = z.coerce
  .number({ error: "must be a number above 0 and at most 1" })
  .gt(0, { error: "must be a number above 0 and at most 1" })
  .max(1, { error: "must be a number above 0 and at most 1" });

/** The `IP_GUARD*` keys, spread into the server's environment schema. */
export const guardEnvShape = {
  IP_GUARD: optional,
  IP_GUARD_RULES_FILE: optional,
  IP_GUARD_KNOWN_HOSTS: optional,
  IP_GUARD_CLASSIFIER_URL: optional,
  IP_GUARD_CLASSIFIER_LABELS: optional,
  IP_GUARD_CLASSIFIER_FLAG_AT: fraction.optional(),
  IP_GUARD_CLASSIFIER_BLOCK_AT: fraction.optional(),
  IP_GUARD_TIMEOUT_MS: z.coerce
    .number({ error: "must be a whole number from 100 to 60000" })
    .int({ error: "must be a whole number from 100 to 60000" })
    .min(100, { error: "must be a whole number from 100 to 60000" })
    .max(60_000, { error: "must be a whole number from 100 to 60000" })
    .default(5000),
  IP_GUARD_MAX_CHARS: z.coerce
    .number({ error: "must be a whole number from 500 to 100000" })
    .int({ error: "must be a whole number from 500 to 100000" })
    .min(500, { error: "must be a whole number from 500 to 100000" })
    .max(100_000, { error: "must be a whole number from 500 to 100000" })
    .default(4000),
  IP_GUARD_FAIL_INPUT: failMode,
  IP_GUARD_FAIL_TOOL_RESULT: failMode,
  IP_GUARD_FAIL_OUTPUT: failMode,
  IP_GUARD_FAIL_MEMORY: failMode,
} as const;

/** The defaults of D4: the stages that read untrusted text fail closed. */
export const GUARD_FAIL_DEFAULTS: Readonly<Record<GuardStage, GuardFailMode>> = {
  input: "open",
  tool_result: "closed",
  output: "open",
  memory: "closed",
};

export interface GuardConfig {
  /** Adapters in order; empty means no guard. */
  readonly adapters: readonly GuardAdapterId[];
  /** The operator's extra heuristic rules, parsed; null when none. */
  readonly rules: RuleFile | null;
  readonly knownHosts: readonly string[];
  readonly classifier: {
    readonly url: string;
    readonly riskyLabels: readonly string[];
    readonly flagAt: number;
    readonly blockAt: number;
  } | null;
  readonly timeoutMs: number;
  readonly maxChars: number;
  readonly fail: Readonly<Record<GuardStage, GuardFailMode>>;
}

type GuardEnv = {
  readonly [K in keyof typeof guardEnvShape]?: z.infer<(typeof guardEnvShape)[K]> | undefined;
} & {
  readonly NODE_ENV?: string | undefined;
  readonly IP_GUARD_TIMEOUT_MS: number;
  readonly IP_GUARD_MAX_CHARS: number;
};

const list = (v: string | undefined): string[] =>
  (v ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "");

/** Reads and checks the guard settings; problems are appended, never thrown. */
export const readGuardConfig = (
  e: GuardEnv,
  read: (path: string) => string,
  problems: string[],
): GuardConfig => {
  const start = problems.length;
  const add = (key: string, msg: string) => problems.push(`${key}: ${msg}; see ${GUARD_DOCS_PAGE}`);

  const adapters: GuardAdapterId[] = [];
  for (const id of list(e.IP_GUARD)) {
    if (!(GUARD_ADAPTER_IDS as readonly string[]).includes(id)) {
      add("IP_GUARD", `unknown adapter ${id}; use ${GUARD_ADAPTER_IDS.join(", ")}`);
    } else if (adapters.includes(id as GuardAdapterId)) {
      add("IP_GUARD", `${id} is listed twice`);
    } else if (id === "fake" && e.NODE_ENV === "production") {
      add("IP_GUARD", "fake is not allowed when NODE_ENV=production");
    } else adapters.push(id as GuardAdapterId);
  }

  let rules: RuleFile | null = null;
  if (e.IP_GUARD_RULES_FILE !== undefined) {
    if (!adapters.includes("heuristic")) {
      add("IP_GUARD_RULES_FILE", "needs the heuristic adapter in IP_GUARD");
    } else {
      try {
        rules = parseRuleFile(JSON.parse(read(e.IP_GUARD_RULES_FILE)), e.IP_GUARD_RULES_FILE);
      } catch (err) {
        if (err instanceof RuleFileError) add("IP_GUARD_RULES_FILE", err.message);
        else {
          const why = err instanceof SyntaxError ? "is not valid JSON" : "cannot be read";
          add("IP_GUARD_RULES_FILE", `${e.IP_GUARD_RULES_FILE}: the file ${why}`);
        }
      }
    }
  }

  let classifier: GuardConfig["classifier"] = null;
  if (adapters.includes("http-classifier")) {
    const url = e.IP_GUARD_CLASSIFIER_URL;
    if (url === undefined) {
      add("IP_GUARD_CLASSIFIER_URL", "is required by the http-classifier adapter");
    } else {
      let ok = false;
      try {
        const u = new URL(url);
        ok = (u.protocol === "http:" || u.protocol === "https:") && u.username === "";
      } catch {
        ok = false;
      }
      if (!ok) add("IP_GUARD_CLASSIFIER_URL", "must be an http(s) URL without credentials");
      const flagAt = e.IP_GUARD_CLASSIFIER_FLAG_AT ?? 0.5;
      const blockAt = e.IP_GUARD_CLASSIFIER_BLOCK_AT ?? 0.9;
      if (blockAt < flagAt) {
        add("IP_GUARD_CLASSIFIER_BLOCK_AT", "must not be below IP_GUARD_CLASSIFIER_FLAG_AT");
      }
      const labels = list(e.IP_GUARD_CLASSIFIER_LABELS);
      if (ok && blockAt >= flagAt) {
        classifier = {
          url,
          riskyLabels: labels.length > 0 ? labels : ["injection", "jailbreak", "unsafe"],
          flagAt,
          blockAt,
        };
      }
    }
  } else {
    for (const key of [
      "IP_GUARD_CLASSIFIER_URL",
      "IP_GUARD_CLASSIFIER_LABELS",
      "IP_GUARD_CLASSIFIER_FLAG_AT",
      "IP_GUARD_CLASSIFIER_BLOCK_AT",
    ] as const) {
      if (e[key] !== undefined) add(key, "needs http-classifier in IP_GUARD");
    }
  }

  const fail: Record<GuardStage, GuardFailMode> = {
    input: e.IP_GUARD_FAIL_INPUT ?? GUARD_FAIL_DEFAULTS.input,
    tool_result: e.IP_GUARD_FAIL_TOOL_RESULT ?? GUARD_FAIL_DEFAULTS.tool_result,
    output: e.IP_GUARD_FAIL_OUTPUT ?? GUARD_FAIL_DEFAULTS.output,
    memory: e.IP_GUARD_FAIL_MEMORY ?? GUARD_FAIL_DEFAULTS.memory,
  };

  return {
    adapters: problems.length > start ? [] : adapters,
    rules,
    knownHosts: list(e.IP_GUARD_KNOWN_HOSTS).map((h) => h.toLowerCase()),
    classifier,
    timeoutMs: e.IP_GUARD_TIMEOUT_MS,
    maxChars: e.IP_GUARD_MAX_CHARS,
    fail,
  };
};
