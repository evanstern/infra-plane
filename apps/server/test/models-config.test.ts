// Spec 122 D2: IP_LLM_FILE (YAML or JSON), the old variables as one provider, and the problems
// the loader reports (each names docs/models.md, none holds a key value).
import { describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";

const base: Env = {
  IP_PUBLIC_URL: "http://localhost:8080/",
  IP_DATABASE_URL: "postgres://ip:ip-db-pass@db.example.internal/ip",
  IP_SESSION_SECRET: "s3cr3t-value-that-is-long-enough-123456",
  IP_OIDC_ISSUER: "https://id.example.internal",
  IP_OIDC_CLIENT_ID: "infra-plane",
  IP_OIDC_CLIENT_SECRET: "client-secret-value",
  IP_OIDC_OPERATOR_GROUP: "ops",
  IP_HYPERVISOR: "fake",
};

const YAML = `
providers:
  local:
    url: http://127.0.0.1:11434/v1
    toolCalling: off
  big:
    url: https://llm.example.com/v1
    keyEnv: BIG_KEY
roles:
  answer: { provider: local, model: llama3 }
  judge: { provider: big, model: large }
localOnly: false
judgeMinAgreement: 0.8
`;

const files: Record<string, string> = { "/etc/ip/llm.yaml": YAML };
const load = (extra: Env, f: Record<string, string> = files) =>
  loadConfig({ ...base, ...extra }, (p) => {
    const v = f[p];
    if (v === undefined) throw new Error("ENOENT");
    return v;
  });
const failure = (extra: Env, f: Record<string, string> = files): ConfigError => {
  try {
    load(extra, f);
  } catch (err) {
    if (err instanceof ConfigError) return err;
    throw err;
  }
  throw new Error("expected ConfigError");
};

describe("IP_LLM_FILE", () => {
  it("parses YAML providers, roles and the bar", () => {
    const c = load({ IP_LLM_FILE: "/etc/ip/llm.yaml", BIG_KEY: "k" });
    expect(c.llm).toBeNull();
    expect(c.models.path).toBe("/etc/ip/llm.yaml");
    expect(c.models.file?.providers.local).toMatchObject({
      adapter: "openai-compatible",
      toolCalling: "off",
    });
    expect(c.models.file?.providers.big?.keyEnv).toBe("BIG_KEY");
    expect(c.models.file?.roles.judge).toEqual({ provider: "big", model: "large" });
    expect(c.models.judgeMinAgreement).toBe(0.8);
  });

  it("parses the same content as JSON", () => {
    const json = JSON.stringify({
      providers: { p: { url: "http://10.0.0.5:8080/v1" } },
      roles: { answer: { provider: "p", model: "m" } },
    });
    const c = load({ IP_LLM_FILE: "/m.json" }, { "/m.json": json });
    expect(c.models.file?.providers.p?.toolCalling).toBe("auto");
    expect(c.models.judgeMinAgreement).toBe(0.9);
  });

  it("IP_JUDGE_MIN_AGREEMENT beats the file", () => {
    const c = load({
      IP_LLM_FILE: "/etc/ip/llm.yaml",
      BIG_KEY: "k",
      IP_JUDGE_MIN_AGREEMENT: "0.5",
    });
    expect(c.models.judgeMinAgreement).toBe(0.5);
  });

  it("IP_JUDGE_MIN_TPR and IP_JUDGE_MIN_TNR set the two bars; the old bar is the fallback", () => {
    const c = load({
      IP_LLM_FILE: "/etc/ip/llm.yaml",
      BIG_KEY: "k",
      IP_JUDGE_MIN_TPR: "0.95",
    });
    expect(c.models.judgeMinTpr).toBe(0.95);
    expect(c.models.judgeMinTnr).toBe(0.8);
    expect(c.models.notes.join(" ")).toContain("superseded");
    const d = load({ IP_LLM_FILE: "/etc/ip/llm.yaml", BIG_KEY: "k", IP_JUDGE_MIN_TNR: "0.7" });
    expect(d.models.judgeMinTpr).toBe(0.8);
    expect(d.models.judgeMinTnr).toBe(0.7);
  });

  it("with no setting at all both bars are 0.9 and there is no note", () => {
    const c = load({}, {});
    expect(c.models.judgeMinTpr).toBe(0.9);
    expect(c.models.judgeMinTnr).toBe(0.9);
    expect(c.models.notes).toEqual([]);
  });

  it("the old variable alone sets both bars and says it is superseded", () => {
    const c = load({ IP_JUDGE_MIN_AGREEMENT: "0.6" }, {});
    expect(c.models.judgeMinTpr).toBe(0.6);
    expect(c.models.judgeMinTnr).toBe(0.6);
    expect(c.models.notes).toHaveLength(1);
  });

  it("a rate bar outside 0 to 1 is a start-up error", () => {
    expect(failure({ IP_JUDGE_MIN_TPR: "1.5" }, {}).message).toContain("IP_JUDGE_MIN_TPR");
  });

  it("is an error together with an old variable", () => {
    const err = failure({ IP_LLM_FILE: "/etc/ip/llm.yaml", IP_LLM_KIND: "fake" });
    expect(err.message).toContain("IP_LLM_FILE");
    expect(err.message).toContain("IP_LLM_KIND");
    expect(err.message).toContain("docs/models.md");
  });

  it("names docs/models.md for a schema error and a missing provider", () => {
    const bad = failure(
      { IP_LLM_FILE: "/m.yaml" },
      {
        "/m.yaml":
          "providers:\n  p: { url: nonsense }\nroles:\n  judge: { provider: ghost, model: m }\n",
      },
    );
    expect(bad.message).toContain("providers.p.url");
    expect(bad.message).toContain("docs/models.md");
    const ghost = failure(
      { IP_LLM_FILE: "/m.yaml" },
      { "/m.yaml": "providers: {}\nroles:\n  judge: { provider: ghost, model: m }\n" },
    );
    expect(ghost.message).toContain('"ghost" is not a provider');
  });

  it("refuses a key variable that is not set, without a value in the message", () => {
    const err = failure({ IP_LLM_FILE: "/etc/ip/llm.yaml" });
    expect(err.message).toContain("BIG_KEY is not set");
  });

  it("refuses an unreadable file and unknown keys", () => {
    expect(failure({ IP_LLM_FILE: "/missing.yaml" }).message).toContain("cannot be read");
    expect(
      failure({ IP_LLM_FILE: "/m.yaml" }, { "/m.yaml": "surprise: true\n" }).message,
    ).toContain("docs/models.md");
  });

  it("refuses a fake adapter in production", () => {
    const f = { "/m.yaml": "providers:\n  f: { adapter: fake, url: 'http://127.0.0.1:1/v1' }\n" };
    expect(failure({ IP_LLM_FILE: "/m.yaml", NODE_ENV: "production" }, f).message).toContain(
      "fake is not allowed",
    );
  });
});

describe("the old variables", () => {
  it("still configure one provider (config.llm), and no file", () => {
    const c = load({
      IP_LLM_KIND: "openai",
      IP_LLM_URL: "http://127.0.0.1:11434/v1",
      IP_LLM_MODEL: "m",
      IP_LLM_JUDGE_MODEL: "j",
    });
    expect(c.llm).toMatchObject({ kind: "openai", model: "m", judgeModel: "j" });
    expect(c.models.file).toBeNull();
    expect(c.models.judgeMinAgreement).toBe(0.9);
  });
});
