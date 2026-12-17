import { describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";
import { buildGuardChain } from "../src/guard-wiring.js";

const base: Env = {
  IP_PUBLIC_URL: "http://localhost:8080/",
  IP_DATABASE_URL: "postgres://ip:ip-db-pass@db.example.internal/ip",
  IP_SESSION_SECRET: ["s3cr3t", "value", "that", "is", "long", "enough", "123456"].join("-"),
  IP_OIDC_ISSUER: "https://id.example.internal",
  IP_OIDC_CLIENT_ID: "infra-plane",
  IP_OIDC_CLIENT_SECRET: "client-secret-value",
  IP_OIDC_OPERATOR_GROUP: "ops",
  IP_HYPERVISOR: "fake",
};

const files: Record<string, string> = {
  "/etc/ip/guard-rules.json": JSON.stringify({
    schema: 1,
    rules: [
      {
        id: "codeword",
        code: "codeword",
        decision: "flag",
        message: "A deployment codeword appeared.",
        patterns: [{ regex: "purple-heron", flags: "i" }],
      },
    ],
  }),
  "/etc/ip/bad-rules.json": JSON.stringify({ schema: 1, rules: [{ id: "x" }] }),
};
const read = (p: string): string => {
  const text = files[p];
  if (text === undefined) throw new Error("ENOENT");
  return text;
};
const fail = (env: Env): string => {
  try {
    loadConfig(env, read);
  } catch (err) {
    if (err instanceof ConfigError) return err.message;
    throw err;
  }
  throw new Error("expected ConfigError");
};

describe("guard config", () => {
  it("is off by default, with the failure modes of D4", () => {
    const c = loadConfig(base, read);
    expect(c.guard.adapters).toEqual([]);
    expect(c.guard.fail).toEqual({
      input: "open",
      tool_result: "closed",
      output: "open",
      memory: "closed",
    });
    expect(c.guard.timeoutMs).toBe(5000);
    expect(c.guard.maxChars).toBe(4000);
    expect(buildGuardChain(c.guard, { llm: () => null }).enabled).toBe(false);
  });

  it("reads the chain in order, its keys and the failure overrides", () => {
    const c = loadConfig(
      {
        ...base,
        IP_GUARD: "heuristic, http-classifier,llm-judge",
        IP_GUARD_RULES_FILE: "/etc/ip/guard-rules.json",
        IP_GUARD_KNOWN_HOSTS: "Example.Internal",
        IP_GUARD_CLASSIFIER_URL: "http://classifier.example.internal:8080/classify",
        IP_GUARD_CLASSIFIER_LABELS: "injection",
        IP_GUARD_CLASSIFIER_FLAG_AT: "0.6",
        IP_GUARD_FAIL_INPUT: "closed",
      },
      read,
    );
    expect(c.guard.adapters).toEqual(["heuristic", "http-classifier", "llm-judge"]);
    expect(c.guard.rules?.rules[0]?.id).toBe("codeword");
    expect(c.guard.knownHosts).toEqual(["example.internal"]);
    expect(c.guard.classifier).toMatchObject({
      flagAt: 0.6,
      blockAt: 0.9,
      riskyLabels: ["injection"],
    });
    expect(c.guard.fail.input).toBe("closed");
    const chain = buildGuardChain(c.guard, { llm: () => null });
    expect(chain.ids).toEqual(["heuristic", "http-classifier", "llm-judge"]);
  });

  it("names the variable and the help page in every problem", () => {
    for (const [env, key] of [
      [{ IP_GUARD: "heuristc" }, "IP_GUARD"],
      [{ IP_GUARD: "heuristic,heuristic" }, "listed twice"],
      [{ IP_GUARD: "http-classifier" }, "IP_GUARD_CLASSIFIER_URL"],
      [
        { IP_GUARD: "heuristic", IP_GUARD_CLASSIFIER_URL: "http://x.example.internal" },
        "needs http-classifier",
      ],
      [
        { IP_GUARD: "heuristic", IP_GUARD_RULES_FILE: "/etc/ip/bad-rules.json" },
        "IP_GUARD_RULES_FILE",
      ],
      [{ IP_GUARD: "heuristic", IP_GUARD_RULES_FILE: "/missing.json" }, "cannot be read"],
      [{ IP_GUARD_RULES_FILE: "/etc/ip/guard-rules.json" }, "needs the heuristic adapter"],
      [{ IP_GUARD_FAIL_MEMORY: "maybe" }, "IP_GUARD_FAIL_MEMORY"],
      [{ IP_GUARD_TIMEOUT_MS: "5" }, "IP_GUARD_TIMEOUT_MS"],
      [{ IP_GUARD: "fake", NODE_ENV: "production" }, "fake is not allowed"],
    ] as const) {
      const message = fail({ ...base, ...env });
      expect(message).toContain(key);
    }
    expect(fail({ ...base, IP_GUARD: "heuristc" })).toContain("docs/help/guard.md");
  });
});
