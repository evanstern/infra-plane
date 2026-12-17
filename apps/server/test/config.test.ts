import { describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";

const SECRET = "s3cr3t-value-that-is-long-enough-123456";

const base: Env = {
  IP_PUBLIC_URL: "http://localhost:8080/",
  IP_DATABASE_URL: "postgres://ip:ip-db-pass@db.example.internal/ip",
  IP_SESSION_SECRET: SECRET,
  IP_OIDC_ISSUER: "https://id.example.internal",
  IP_OIDC_CLIENT_ID: "infra-plane",
  IP_OIDC_CLIENT_SECRET: "client-secret-value",
  IP_OIDC_OPERATOR_GROUP: "ops",
  IP_HYPERVISOR: "fake",
};

const failure = (env: Env, read?: (p: string) => string): ConfigError => {
  try {
    loadConfig(env, read);
  } catch (err) {
    if (err instanceof ConfigError) return err;
    throw err;
  }
  throw new Error("expected ConfigError");
};

describe("loadConfig retrospective (spec 177)", () => {
  it("runs nothing by default and reads the variables when set", () => {
    expect(loadConfig(base).retro.miners).toEqual([]);
    const c = loadConfig({
      ...base,
      IP_RETRO_MINERS: "knowledge-gaps,eval-cases",
      IP_RETRO_SCHEDULE: "30 7 * * 2",
      IP_RETRO_WINDOW_DAYS: "14",
      IP_RETRO_MAX_PROPOSALS: "5",
    });
    expect(c.retro).toMatchObject({
      miners: ["knowledge-gaps", "eval-cases"],
      schedule: { kind: "weekly", day: "tue", at: "07:30" },
      windowDays: 14,
      maxProposals: 5,
    });
  });

  it("names the variable and the docs page of each problem", () => {
    const err = failure({ ...base, IP_RETRO_MINERS: "nope", IP_RETRO_WINDOW_DAYS: "0" });
    expect(err.problems.filter((p) => p.includes("IP_RETRO_"))).toHaveLength(2);
    expect(err.problems.join("\n")).toContain("docs/retrospective.md");
  });
});

describe("loadConfig memory (spec 179)", () => {
  it("offers no memory by default", () => {
    expect(loadConfig(base).memory).toMatchObject({ adapter: null, git: null });
  });

  it("reads the git adapter", () => {
    const c = loadConfig({
      ...base,
      IP_MEMORY: "git",
      IP_MEMORY_GIT_DIR: "/data/memory",
      IP_MEMORY_TTL_DAYS: "90",
    });
    expect(c.memory).toMatchObject({
      adapter: "git",
      ttlDays: 90,
      git: { dir: "/data/memory", push: false },
    });
  });

  it("names the variable and the doc page of each problem", () => {
    const err = failure({ ...base, IP_MEMORY: "git" });
    expect(err.problems.join("\n")).toMatch(/IP_MEMORY_GIT_DIR is required.*docs\/memory\/git\.md/);
  });

  it("refuses the fake adapter in production", () => {
    const err = failure({ ...base, NODE_ENV: "production", IP_MEMORY: "fake" });
    expect(err.problems.join("\n")).toContain("IP_MEMORY: fake");
  });
});

describe("loadConfig", () => {
  it("applies defaults and trims the public URL", () => {
    const c = loadConfig(base);
    expect(c.port).toBe(8080);
    expect(c.planTtlMinutes).toBe(15);
    expect(c.publicUrl).toBe("http://localhost:8080");
    expect(c.oidc.groupsClaim).toBe("groups");
    expect(c.oidc.allowInsecureHttp).toBe(false);
    expect(c.hypervisor).toEqual({ kind: "fake" });
  });

  it("parses the subject allow-list and numbers", () => {
    const c = loadConfig({
      ...base,
      IP_OIDC_OPERATOR_GROUP: undefined,
      IP_OIDC_OPERATOR_SUBJECTS: " a , b,,c ",
      IP_PORT: "9090",
      IP_PLAN_TTL_MINUTES: "120",
    });
    expect(c.oidc.operatorSubjects).toEqual(["a", "b", "c"]);
    expect(c.oidc.operatorGroup).toBeUndefined();
    expect(c.port).toBe(9090);
    expect(c.planTtlMinutes).toBe(120);
  });

  it("refuses a start with neither operator setting", () => {
    const err = failure({ ...base, IP_OIDC_OPERATOR_GROUP: undefined });
    expect(err.message).toContain("IP_OIDC_OPERATOR_GROUP");
  });

  it("rejects a plan TTL outside 1-120", () => {
    expect(failure({ ...base, IP_PLAN_TTL_MINUTES: "0" }).message).toContain("IP_PLAN_TTL_MINUTES");
    expect(failure({ ...base, IP_PLAN_TTL_MINUTES: "121" }).message).toContain(
      "IP_PLAN_TTL_MINUTES",
    );
  });

  it("reads IP_AUDIT_READ_WINDOW_SEC, defaults to 600, and refuses a value outside 0-86400", () => {
    expect(loadConfig(base).auditReadWindowSec).toBe(600);
    expect(loadConfig({ ...base, IP_AUDIT_READ_WINDOW_SEC: "0" }).auditReadWindowSec).toBe(0);
    expect(loadConfig({ ...base, IP_AUDIT_READ_WINDOW_SEC: "86400" }).auditReadWindowSec).toBe(
      86400,
    );
    for (const bad of ["-1", "86401", "1.5", "ten"]) {
      const err = failure({ ...base, IP_AUDIT_READ_WINDOW_SEC: bad });
      expect(err.message).toContain("IP_AUDIT_READ_WINDOW_SEC");
      expect(err.message).toContain("docs/deploy.md");
    }
  });

  it("reads IP_TIMEZONE, defaults to UTC, and refuses an unknown zone", () => {
    expect(loadConfig(base).timeZone).toBe("UTC");
    expect(loadConfig({ ...base, IP_TIMEZONE: "Europe/Berlin" }).timeZone).toBe("Europe/Berlin");
    expect(loadConfig({ ...base, IP_TIMEZONE: "" }).timeZone).toBe("UTC");
    const err = failure({ ...base, IP_TIMEZONE: "Mars/Olympus" });
    expect(err.message).toContain("IP_TIMEZONE");
    expect(err.message).toContain("IANA");
    expect(err.message).not.toContain("Mars/Olympus");
  });

  it("names the variable but never the value of a short secret", () => {
    const err = failure({ ...base, IP_SESSION_SECRET: "short-but-secret" });
    expect(err.message).toContain("IP_SESSION_SECRET");
    expect(err.message).not.toContain("short-but-secret");
  });

  it("never echoes values in any error", () => {
    const err = failure({
      IP_PUBLIC_URL: "not-a-url-secretish",
      IP_DATABASE_URL: "postgres://u:dbpw@x/y",
      IP_SESSION_SECRET: "tiny-secret",
      IP_OIDC_ISSUER: "also-not-a-url",
      IP_HYPERVISOR: "vmware-secretish",
      IP_PORT: "port-secretish",
    });
    for (const v of ["not-a-url-secretish", "tiny-secret", "vmware-secretish", "port-secretish"]) {
      expect(err.message).not.toContain(v);
    }
    for (const name of [
      "IP_PUBLIC_URL",
      "IP_SESSION_SECRET",
      "IP_OIDC_ISSUER",
      "IP_OIDC_CLIENT_ID",
      "IP_OIDC_CLIENT_SECRET",
      "IP_HYPERVISOR",
      "IP_PORT",
    ]) {
      expect(err.message).toContain(name);
    }
  });

  it("reads secrets from _FILE and trims one trailing newline", () => {
    const files: Record<string, string> = {
      "/run/secrets/session": `${SECRET}\n`,
      "/run/secrets/oidc": "from-file\n",
    };
    const c = loadConfig(
      {
        ...base,
        IP_SESSION_SECRET: undefined,
        IP_SESSION_SECRET_FILE: "/run/secrets/session",
        IP_OIDC_CLIENT_SECRET: undefined,
        IP_OIDC_CLIENT_SECRET_FILE: "/run/secrets/oidc",
      },
      (p) => {
        const v = files[p];
        if (v === undefined) throw new Error("ENOENT");
        return v;
      },
    );
    expect(c.sessionSecret).toBe(SECRET);
    expect(c.oidc.clientSecret).toBe("from-file");
  });

  it("refuses both X and X_FILE, and an unreadable file", () => {
    const both = failure({ ...base, IP_DATABASE_URL_FILE: "/run/secrets/db" }, () => "x");
    expect(both.message).toContain("IP_DATABASE_URL_FILE");
    const unreadable = failure(
      { ...base, IP_OIDC_CLIENT_SECRET: undefined, IP_OIDC_CLIENT_SECRET_FILE: "/nope" },
      () => {
        throw new Error("ENOENT");
      },
    );
    expect(unreadable.message).toContain("IP_OIDC_CLIENT_SECRET_FILE");
  });

  it("requires Proxmox settings only for IP_HYPERVISOR=proxmox", () => {
    const err = failure({ ...base, IP_HYPERVISOR: "proxmox" });
    expect(err.message).toContain("IP_PVE_URL");
    expect(err.message).toContain("IP_PVE_TOKEN_ID");
    expect(err.message).toContain("IP_PVE_TOKEN_SECRET");
    const c = loadConfig({
      ...base,
      IP_HYPERVISOR: "proxmox",
      IP_PVE_URL: "https://pve.example.internal:8006",
      IP_PVE_TOKEN_ID: "ip@pve!ip",
      IP_PVE_TOKEN_SECRET: "pve-secret",
      IP_PVE_INSECURE_TLS: "true",
    });
    expect(c.hypervisor).toMatchObject({ kind: "proxmox", insecureTls: true });
  });

  describe("IP_PVE_TOKEN_SECRET whitespace", () => {
    const pve: Env = {
      ...base,
      IP_HYPERVISOR: "proxmox",
      IP_PVE_URL: "https://pve.example.internal:8006",
      IP_PVE_TOKEN_ID: "ip@pve!ip",
    };

    it.each([
      ["a trailing space", "pve-secret "],
      ["a trailing newline", "pve-secret\n"],
      ["a leading space", " pve-secret"],
      ["an internal space", "pve secret"],
      ["an internal tab", "pve\tsecret"],
      ["only whitespace", "   "],
    ])("refuses %s in the environment form, without printing the value", (_name, value) => {
      const err = failure({ ...pve, IP_PVE_TOKEN_SECRET: value });
      expect(err.problems).toContain("IP_PVE_TOKEN_SECRET: must not contain whitespace");
      expect(err.message).not.toContain("pve-secret");
    });

    it("refuses whitespace in the _FILE form, but drops one trailing newline", () => {
      const env = { ...pve, IP_PVE_TOKEN_SECRET_FILE: "/run/secrets/pve" };
      const err = failure(env, () => "pve-secret \n");
      expect(err.problems).toContain("IP_PVE_TOKEN_SECRET: must not contain whitespace");
      expect(err.message).not.toContain("pve-secret");
      expect(failure(env, () => "pve secret\n").problems).toContain(
        "IP_PVE_TOKEN_SECRET: must not contain whitespace",
      );
      for (const content of ["pve-secret\n", "pve-secret\r\n", "pve-secret"]) {
        expect(loadConfig(env, () => content).hypervisor).toMatchObject({
          kind: "proxmox",
          tokenSecret: "pve-secret",
        });
      }
    });

    it("does not apply when the hypervisor is fake", () => {
      expect(loadConfig({ ...base, IP_PVE_TOKEN_SECRET: "a b" }).hypervisor).toEqual({
        kind: "fake",
      });
    });
  });

  it("refuses insecure OIDC in production", () => {
    expect(
      loadConfig({ ...base, IP_OIDC_ALLOW_INSECURE_HTTP: "true" }).oidc.allowInsecureHttp,
    ).toBe(true);
    const err = failure({ ...base, IP_OIDC_ALLOW_INSECURE_HTTP: "true", NODE_ENV: "production" });
    expect(err.message).toContain("IP_OIDC_ALLOW_INSECURE_HTTP");
  });

  describe("cited Q&A variables", () => {
    it("defaults: no model, no Akashic, 4000 ms, 10 turns", () => {
      const c = loadConfig(base);
      expect(c.llm).toBeNull();
      expect(c.akashic).toBeNull();
      expect(c.sourceDeadlineMs).toBe(4000);
      expect(c.qaMaxTurns).toBe(10);
    });

    it("accepts the fake model with no further settings", () => {
      expect(loadConfig({ ...base, IP_LLM_KIND: "fake" }).llm).toEqual({ kind: "fake" });
    });

    it("selects the demo document source only on request, with an optional control port", () => {
      expect(loadConfig(base).fakeSource).toBeNull();
      expect(loadConfig({ ...base, IP_FAKE_SOURCE: "true" }).fakeSource).toEqual({
        controlPort: null,
      });
      expect(
        loadConfig({ ...base, IP_FAKE_SOURCE: "true", IP_FAKE_SOURCE_CONTROL_PORT: "9501" })
          .fakeSource,
      ).toEqual({ controlPort: 9501 });
    });

    it("reads IP_EVAL_SETS as name=path pairs and checks each file", () => {
      const good = JSON.stringify({
        schema: 1,
        name: "site",
        cases: [{ id: "c1", question: "Where is the runbook?", expect: "answer", mustCite: ["a"] }],
      });
      const files: Record<string, string> = {
        "/x/site.json": good,
        "/x/other.json": good.replace('"site"', '"other"'),
        "/x/bad.json": "{",
        "/x/shape.json": JSON.stringify({ schema: 1, name: "site", cases: [] }),
      };
      const read = (p: string) => {
        const f = files[p];
        if (f === undefined) throw new Error("missing");
        return f;
      };
      expect(loadConfig(base, read).evalSets).toEqual([]);
      const two = loadConfig(
        { ...base, IP_EVAL_SETS: "site=/x/site.json, other=/x/other.json" },
        read,
      );
      expect(two.evalSets.map((s) => s.name)).toEqual(["site", "other"]);
      const problem = (v: string, demo = false) => {
        try {
          loadConfig(
            { ...base, IP_EVAL_SETS: v, ...(demo ? { IP_FAKE_SOURCE: "true" } : {}) },
            read,
          );
        } catch (err) {
          return (err as Error).message;
        }
        return "";
      };
      expect(problem("site")).toContain("name=path");
      expect(problem("site=/x/gone.json")).toContain("cannot be read");
      expect(problem("site=/x/bad.json")).toContain("not valid JSON");
      expect(problem("site=/x/shape.json")).toContain("cases");
      expect(problem("other=/x/site.json")).toContain('must be "other"');
      expect(problem("site=/x/site.json,site=/x/site.json")).toContain("twice");
      expect(problem("demo=/x/site.json", true)).toContain("reserved");
    });

    describe("history source (spec 070)", () => {
      const withHistory = {
        IP_HISTORY_REPOS: "example/infra, example/other",
        IP_GITHUB_TOKEN: "ghp-tok",
      };

      it("is off when IP_HISTORY_REPOS is unset", () => {
        expect(loadConfig(base).history).toBeNull();
      });

      it("reads the repositories and the token, defaulting the API root", () => {
        expect(loadConfig({ ...base, ...withHistory }).history).toEqual({
          repos: ["example/infra", "example/other"],
          token: "ghp-tok",
          apiUrl: "https://api.github.com",
        });
        expect(
          loadConfig({
            ...base,
            ...withHistory,
            IP_GITHUB_API_URL: "https://git.example.internal/api/v3/",
          }).history?.apiUrl,
        ).toBe("https://git.example.internal/api/v3");
      });

      it("reads the token from IP_GITHUB_TOKEN_FILE", () => {
        const c = loadConfig(
          { ...base, IP_HISTORY_REPOS: "example/infra", IP_GITHUB_TOKEN_FILE: "/run/secrets/gh" },
          () => "ghp-from-file\n",
        );
        expect(c.history?.token).toBe("ghp-from-file");
      });

      it("refuses a malformed entry, naming the variable and not the value", () => {
        for (const bad of [
          "infra",
          "a/b/c",
          "example/",
          "/infra",
          "example/infra,,",
          "has space/x",
        ]) {
          const err = failure({ ...base, IP_HISTORY_REPOS: bad, IP_GITHUB_TOKEN: "ghp-tok" });
          expect(err.message).toContain("IP_HISTORY_REPOS");
        }
        const leaky = failure({
          ...base,
          IP_HISTORY_REPOS: "notarepo-secretish",
          IP_GITHUB_TOKEN: "t",
        });
        expect(leaky.message).not.toContain("secretish");
        expect(
          failure({
            ...base,
            IP_HISTORY_REPOS: "example/infra,example/infra",
            IP_GITHUB_TOKEN: "t",
          }).message,
        ).toContain("listed twice");
      });

      it("refuses repositories without a token, and a bad API URL", () => {
        const err = failure({ ...base, IP_HISTORY_REPOS: "example/infra" });
        expect(err.message).toContain("IP_GITHUB_TOKEN");
        const url = failure({ ...base, ...withHistory, IP_GITHUB_API_URL: "nope-secretish" });
        expect(url.message).toContain("IP_GITHUB_API_URL");
        expect(url.message).not.toContain("secretish");
      });

      it("refuses a token or API root with no repositories", () => {
        expect(failure({ ...base, IP_GITHUB_TOKEN: "ghp-tok" }).message).toContain(
          "IP_HISTORY_REPOS",
        );
      });

      it("refuses both IP_GITHUB_TOKEN and IP_GITHUB_TOKEN_FILE", () => {
        const err = failure({
          ...base,
          IP_HISTORY_REPOS: "example/infra",
          IP_GITHUB_TOKEN: "a",
          IP_GITHUB_TOKEN_FILE: "/g",
        });
        expect(err.message).toContain("IP_GITHUB_TOKEN");
        expect(err.message).not.toContain('"a"');
      });
    });

    describe("knowledge capture (spec 072)", () => {
      it("is off by default", () => {
        const c = loadConfig(base);
        expect(c.knowledge).toBeNull();
        expect(c.change).toBeNull();
      });

      it("reads IP_KNOWLEDGE_STORE=akashic with the Akashic connection", () => {
        const c = loadConfig({
          ...base,
          IP_KNOWLEDGE_STORE: "akashic",
          IP_AKASHIC_URL: "http://akashic.example.internal:8000/mcp",
        });
        expect(c.knowledge).toEqual({ store: "akashic" });
      });

      it("refuses akashic without IP_AKASHIC_URL, and an unknown store", () => {
        expect(failure({ ...base, IP_KNOWLEDGE_STORE: "akashic" }).message).toContain(
          "IP_KNOWLEDGE_STORE",
        );
        expect(failure({ ...base, IP_KNOWLEDGE_STORE: "other" }).message).toContain(
          "IP_KNOWLEDGE_STORE",
        );
      });

      it("allows the fake store outside production and refuses it in production", () => {
        expect(loadConfig({ ...base, IP_KNOWLEDGE_STORE: "fake" }).knowledge).toEqual({
          store: "fake",
        });
        const err = failure({ ...base, NODE_ENV: "production", IP_KNOWLEDGE_STORE: "fake" });
        expect(err.message).toContain("IP_KNOWLEDGE_STORE");
        expect(err.message).toContain("production");
      });

      it("reads IP_CHANGE_REPOS with the shared token and API root", () => {
        const c = loadConfig({
          ...base,
          IP_CHANGE_REPOS: "example/infra, example/runbooks",
          IP_GITHUB_TOKEN: "ghp-tok",
          IP_GITHUB_API_URL: "https://github.example.internal/api/v3/",
        });
        expect(c.change).toEqual({
          repos: ["example/infra", "example/runbooks"],
          token: "ghp-tok",
          apiUrl: "https://github.example.internal/api/v3",
        });
        expect(c.history).toBeNull();
      });

      it("shares one token between the history and change lists", () => {
        const c = loadConfig({
          ...base,
          IP_HISTORY_REPOS: "example/infra",
          IP_CHANGE_REPOS: "example/infra",
          IP_GITHUB_TOKEN: "ghp-tok",
        });
        expect(c.history?.repos).toEqual(["example/infra"]);
        expect(c.change?.repos).toEqual(["example/infra"]);
      });

      it("reads IP_AGENT_PR_REPOS separately from IP_CHANGE_REPOS, with a daily cap default of 10 (spec 117)", () => {
        const c = loadConfig({
          ...base,
          IP_CHANGE_REPOS: "example/runbooks",
          IP_AGENT_PR_REPOS: "example/infra, example/docs",
          IP_GITHUB_TOKEN: "ghp-tok",
        });
        expect(c.agentPr?.repos).toEqual(["example/infra", "example/docs"]);
        expect(c.change?.repos).toEqual(["example/runbooks"]);
        expect(c.agentPrDailyMax).toBe(10);
        expect(loadConfig({ ...base, IP_AGENT_PR_DAILY_MAX: "0" }).agentPrDailyMax).toBe(0);
        expect(loadConfig(base).agentPr).toBeNull();
      });

      it("refuses agent PR repositories without a token, a malformed entry, a duplicate, and a bad cap", () => {
        expect(failure({ ...base, IP_AGENT_PR_REPOS: "example/infra" }).message).toContain(
          "IP_GITHUB_TOKEN",
        );
        const bad = failure({ ...base, IP_AGENT_PR_REPOS: "secretish", IP_GITHUB_TOKEN: "t" });
        expect(bad.message).toContain("IP_AGENT_PR_REPOS");
        expect(bad.message).not.toContain("secretish");
        expect(
          failure({
            ...base,
            IP_AGENT_PR_REPOS: "example/infra,example/infra",
            IP_GITHUB_TOKEN: "t",
          }).message,
        ).toContain("listed twice");
        expect(failure({ ...base, IP_AGENT_PR_DAILY_MAX: "-1" }).message).toContain(
          "IP_AGENT_PR_DAILY_MAX",
        );
      });

      it("refuses change repositories without a token, a malformed entry, and a bare token", () => {
        expect(failure({ ...base, IP_CHANGE_REPOS: "example/infra" }).message).toContain(
          "IP_GITHUB_TOKEN",
        );
        const bad = failure({
          ...base,
          IP_CHANGE_REPOS: "secretish",
          IP_GITHUB_TOKEN: "t",
        });
        expect(bad.message).toContain("IP_CHANGE_REPOS");
        expect(bad.message).not.toContain("secretish");
        expect(failure({ ...base, IP_GITHUB_TOKEN: "t" }).message).toContain("IP_CHANGE_REPOS");
      });
    });

    it("refuses a source control port without the demo source, and the demo source with Akashic", () => {
      expect(failure({ ...base, IP_FAKE_SOURCE_CONTROL_PORT: "9501" }).message).toContain(
        "IP_FAKE_SOURCE_CONTROL_PORT",
      );
      expect(
        failure({ ...base, IP_FAKE_SOURCE: "true", IP_FAKE_SOURCE_CONTROL_PORT: "0" }).message,
      ).toContain("IP_FAKE_SOURCE_CONTROL_PORT");
      const both = failure({
        ...base,
        IP_FAKE_SOURCE: "true",
        IP_AKASHIC_URL: "https://akashic.example.internal/mcp",
      });
      expect(both.message).toContain("IP_FAKE_SOURCE");
    });

    it("requires URL and model for the openai kind, and defaults the judge to the model", () => {
      const err = failure({ ...base, IP_LLM_KIND: "openai" });
      expect(err.message).toContain("IP_LLM_URL");
      expect(err.message).toContain("IP_LLM_MODEL");
      const c = loadConfig({
        ...base,
        IP_LLM_KIND: "openai",
        IP_LLM_URL: "https://llm.example.internal/v1",
        IP_LLM_MODEL: "model-a",
        IP_LLM_API_KEY: "llm-key-value",
      });
      expect(c.llm).toEqual({
        kind: "openai",
        url: "https://llm.example.internal/v1",
        apiKey: "llm-key-value",
        model: "model-a",
        judgeModel: "model-a",
      });
      const j = loadConfig({
        ...base,
        IP_LLM_KIND: "openai",
        IP_LLM_URL: "https://llm.example.internal/v1",
        IP_LLM_MODEL: "model-a",
        IP_LLM_JUDGE_MODEL: "model-b",
      });
      expect(j.llm).toMatchObject({ judgeModel: "model-b", apiKey: undefined });
    });

    it("rejects an unknown kind and a bad URL without echoing values", () => {
      const err = failure({ ...base, IP_LLM_KIND: "anthropic-secretish" });
      expect(err.message).toContain("IP_LLM_KIND");
      expect(err.message).not.toContain("secretish");
      const ak = failure({ ...base, IP_AKASHIC_URL: "not-a-url-secretish" });
      expect(ak.message).toContain("IP_AKASHIC_URL");
      expect(ak.message).not.toContain("secretish");
      const bad = failure({
        ...base,
        IP_LLM_KIND: "openai",
        IP_LLM_URL: "nope-secretish",
        IP_LLM_MODEL: "m",
      });
      expect(bad.message).toContain("IP_LLM_URL");
      expect(bad.message).not.toContain("secretish");
    });

    it("refuses the fake model and the demo document source in production", () => {
      const model = failure({ ...base, NODE_ENV: "production", IP_LLM_KIND: "fake" });
      expect(model.message).toContain("IP_LLM_KIND");
      expect(model.message).toContain("NODE_ENV=production");
      const source = failure({ ...base, NODE_ENV: "production", IP_FAKE_SOURCE: "true" });
      expect(source.message).toContain("IP_FAKE_SOURCE");
      expect(source.message).toContain("NODE_ENV=production");
      // A false value is not a fake source, and development keeps both.
      expect(
        loadConfig({ ...base, NODE_ENV: "production", IP_FAKE_SOURCE: "false" }).fakeSource,
      ).toBeNull();
      const dev = loadConfig({
        ...base,
        NODE_ENV: "development",
        IP_LLM_KIND: "fake",
        IP_FAKE_SOURCE: "true",
      });
      expect(dev.llm).toEqual({ kind: "fake" });
      expect(dev.fakeSource).not.toBeNull();
    });

    it("reads IP_LLM_TOOL_CALLING into the openai config, absent by default", () => {
      const env = {
        ...base,
        IP_LLM_KIND: "openai",
        IP_LLM_URL: "https://llm.example.internal/v1",
        IP_LLM_MODEL: "m",
      };
      expect(loadConfig(env).llm).not.toHaveProperty("toolCalling");
      expect(loadConfig({ ...env, IP_LLM_TOOL_CALLING: "true" }).llm).toMatchObject({
        toolCalling: true,
      });
      expect(failure({ ...env, IP_LLM_TOOL_CALLING: "maybe" }).message).toContain(
        "IP_LLM_TOOL_CALLING",
      );
    });

    it("refuses an IP_LLM_URL that ends in /chat/completions, trailing slash tolerated", () => {
      for (const url of [
        "https://llm.example.internal/v1/chat/completions",
        "https://llm.example.internal/v1/chat/completions/",
      ]) {
        const err = failure({ ...base, IP_LLM_KIND: "openai", IP_LLM_URL: url, IP_LLM_MODEL: "m" });
        expect(err.message).toContain("IP_LLM_URL");
        expect(err.message).toContain("API base");
        expect(err.message).toContain("/chat/completions");
      }
      expect(
        loadConfig({
          ...base,
          IP_LLM_KIND: "openai",
          IP_LLM_URL: "https://llm.example.internal/v1/",
          IP_LLM_MODEL: "m",
        }).llm,
      ).toMatchObject({ kind: "openai" });
    });

    it("leaves Akashic disabled when IP_AKASHIC_URL is unset, even with a token", () => {
      expect(loadConfig({ ...base, IP_AKASHIC_TOKEN: "tok" }).akashic).toBeNull();
      expect(
        loadConfig({
          ...base,
          IP_AKASHIC_URL: "https://akashic.example.internal/mcp",
          IP_AKASHIC_TOKEN: "tok",
        }).akashic,
      ).toEqual({ url: "https://akashic.example.internal/mcp", token: "tok" });
    });

    it("reads IP_LLM_API_KEY and IP_AKASHIC_TOKEN from _FILE", () => {
      const files: Record<string, string> = {
        "/run/secrets/llm": "llm-from-file\n",
        "/run/secrets/ak": "ak-from-file\n",
      };
      const c = loadConfig(
        {
          ...base,
          IP_LLM_KIND: "openai",
          IP_LLM_URL: "https://llm.example.internal/v1",
          IP_LLM_MODEL: "m",
          IP_LLM_API_KEY_FILE: "/run/secrets/llm",
          IP_AKASHIC_URL: "https://akashic.example.internal/mcp",
          IP_AKASHIC_TOKEN_FILE: "/run/secrets/ak",
        },
        (p) => files[p] ?? "",
      );
      expect(c.llm).toMatchObject({ apiKey: "llm-from-file" });
      expect(c.akashic?.token).toBe("ak-from-file");
    });

    it("refuses both X and X_FILE for the new secrets, naming the variable", () => {
      const err = failure(
        {
          ...base,
          IP_LLM_API_KEY: "a",
          IP_LLM_API_KEY_FILE: "/f",
          IP_AKASHIC_TOKEN: "b",
          IP_AKASHIC_TOKEN_FILE: "/g",
        },
        () => "x",
      );
      expect(err.message).toContain("IP_LLM_API_KEY");
      expect(err.message).toContain("IP_AKASHIC_TOKEN");
    });

    it("reads the engine limits, with defaults, and refuses invalid ones (spec 085 D1)", () => {
      expect(loadConfig(base).engineLimits).toEqual({ unreachableAfter: 3, slowFraction: 0.5 });
      expect(
        loadConfig({ ...base, IP_ENGINE_UNREACHABLE_AFTER: "5", IP_ENGINE_SLOW_FRACTION: "0.25" })
          .engineLimits,
      ).toEqual({ unreachableAfter: 5, slowFraction: 0.25 });
      expect(loadConfig({ ...base, IP_ENGINE_SLOW_FRACTION: "1" }).engineLimits.slowFraction).toBe(
        1,
      );
      for (const bad of ["0", "-1", "1.5", "x", "2.5"]) {
        expect(failure({ ...base, IP_ENGINE_UNREACHABLE_AFTER: bad }).message).toContain(
          "IP_ENGINE_UNREACHABLE_AFTER",
        );
      }
      for (const bad of ["0", "-0.1", "1.1", "x"]) {
        expect(failure({ ...base, IP_ENGINE_SLOW_FRACTION: bad }).message).toContain(
          "IP_ENGINE_SLOW_FRACTION",
        );
      }
    });

    it("turns the app-docs source on by default and off by IP_APP_DOCS=off (spec 096)", () => {
      expect(loadConfig(base).appDocs).toEqual({ dir: null, version: null });
      expect(loadConfig({ ...base, IP_APP_DOCS: "on" }).appDocs).not.toBeNull();
      expect(loadConfig({ ...base, IP_APP_DOCS: "off" }).appDocs).toBeNull();
      expect(
        loadConfig({ ...base, IP_APP_DOCS_DIR: "/app/docs/help", IP_APP_VERSION: "1.4.0" }).appDocs,
      ).toEqual({ dir: "/app/docs/help", version: "1.4.0" });
    });

    it("names the variable and the doc page when IP_APP_DOCS is bad", () => {
      const message = failure({ ...base, IP_APP_DOCS: "maybe" }).message;
      expect(message).toContain("IP_APP_DOCS");
      expect(message).toContain("docs/deploy.md");
    });

    it("bounds the deadline and the turn limit", () => {
      expect(
        loadConfig({ ...base, IP_SOURCE_DEADLINE_MS: "250", IP_QA_MAX_TURNS: "3" }),
      ).toMatchObject({
        sourceDeadlineMs: 250,
        qaMaxTurns: 3,
      });
      expect(failure({ ...base, IP_SOURCE_DEADLINE_MS: "5" }).message).toContain(
        "IP_SOURCE_DEADLINE_MS",
      );
      expect(failure({ ...base, IP_QA_MAX_TURNS: "0" }).message).toContain("IP_QA_MAX_TURNS");
      expect(failure({ ...base, IP_QA_MAX_TURNS: "x" }).message).toContain("IP_QA_MAX_TURNS");
    });

    it("bounds the judge token budget", () => {
      expect(loadConfig(base)).toMatchObject({ qaJudgeMaxTokens: 256 });
      expect(loadConfig({ ...base, IP_QA_JUDGE_MAX_TOKENS: "64" })).toMatchObject({
        qaJudgeMaxTokens: 64,
      });
      for (const v of ["8", "5000", "abc"]) {
        expect(failure({ ...base, IP_QA_JUDGE_MAX_TOKENS: v }).message).toContain(
          "IP_QA_JUDGE_MAX_TOKENS",
        );
      }
    });

    describe("backups (spec 030)", () => {
      it("applies the data-model defaults", () => {
        expect(loadConfig(base).backup).toEqual({
          subjectsFile: null,
          subjectsConfig: { defaults: { intervalHours: 24, graceRatio: 0.5 }, services: [] },
          archiveDir: null,
          refreshSec: 300,
          verifyBytes: 2147483648,
          proofMaxAgeDays: 180,
          vmStorage: undefined,
          skipFile: null,
          skipEntries: [],
          warnSizeBytes: 200e9,
          fleecingStorage: undefined,
          compress: "zstd",
          stepDeadlineMs: 240 * 60_000,
        });
      });

      it("reads each variable", () => {
        const c = loadConfig({
          ...base,
          IP_BACKUP_ARCHIVE_DIR: "/srv/archive",
          IP_BACKUP_REFRESH_SEC: "30",
          IP_BACKUP_VERIFY_BYTES: "1000",
          IP_BACKUP_PROOF_MAX_AGE_DAYS: "90",
          IP_BACKUP_VM_STORAGE: "pbs-main",
          IP_BACKUP_STEP_DEADLINE_MIN: "15",
        });
        expect(c.backup).toMatchObject({
          archiveDir: "/srv/archive",
          refreshSec: 30,
          verifyBytes: 1000,
          proofMaxAgeDays: 90,
          vmStorage: "pbs-main",
          stepDeadlineMs: 15 * 60_000,
        });
      });

      it("bounds the ranges", () => {
        for (const [k, v] of [
          ["IP_BACKUP_REFRESH_SEC", "29"],
          ["IP_BACKUP_REFRESH_SEC", "3601"],
          ["IP_BACKUP_STEP_DEADLINE_MIN", "14"],
          ["IP_BACKUP_STEP_DEADLINE_MIN", "1441"],
          ["IP_BACKUP_PROOF_MAX_AGE_DAYS", "0"],
          ["IP_BACKUP_VERIFY_BYTES", "x"],
          ["IP_BACKUP_FLEECING_STORAGE", "local lvm;rm"],
          ["IP_BACKUP_FLEECING_STORAGE", "a,storage=b"],
          ["IP_BACKUP_WARN_SIZE_GB", "-1"],
          ["IP_BACKUP_WARN_SIZE_GB", "x"],
          ["IP_BACKUP_WARN_SIZE_GB", "100001"],
          ["IP_BACKUP_COMPRESS", "bzip2"],
          ["IP_BACKUP_COMPRESS", "ZSTD"],
        ] as const) {
          expect(failure({ ...base, [k]: v }).message).toContain(k);
        }
      });

      it("reads IP_BACKUP_COMPRESS and names docs/backups.md when it is wrong (spec 107 SC4)", () => {
        for (const mode of ["zstd", "gzip", "lzo", "none"] as const) {
          expect(loadConfig({ ...base, IP_BACKUP_COMPRESS: mode }).backup.compress).toBe(mode);
        }
        expect(failure({ ...base, IP_BACKUP_COMPRESS: "bzip2" }).message).toContain(
          "docs/backups.md",
        );
      });

      const file = { ...base, IP_BACKUP_SUBJECTS_FILE: "/etc/subjects.json" };

      it("parses the declared list", () => {
        const json = JSON.stringify({
          defaults: { intervalHours: 12, graceRatio: 0.25 },
          services: [
            { name: "db", intervalHours: 6 },
            { name: "cache", notBackedUp: "rebuilt" },
          ],
        });
        const c = loadConfig(file, () => json);
        expect(c.backup.subjectsFile).toBe("/etc/subjects.json");
        expect(c.backup.subjectsConfig).toEqual({
          defaults: { intervalHours: 12, graceRatio: 0.25 },
          services: [
            { name: "db", intervalHours: 6 },
            { name: "cache", notBackedUp: "rebuilt" },
          ],
        });
      });

      it("names the path for an unreadable, malformed or invalid file", () => {
        const unreadable = failure(file, () => {
          throw new Error("nope");
        });
        expect(unreadable.problems.join("\n")).toContain("/etc/subjects.json");
        expect(failure(file, () => "{not json").problems.join("\n")).toContain(
          "/etc/subjects.json",
        );
        for (const bad of [
          { services: [{ name: "" }] },
          { services: [{ name: "a" }, { name: "a" }] },
          { defaults: { intervalHours: 0, graceRatio: 0.5 }, services: [] },
          { defaults: { intervalHours: 24, graceRatio: 2 }, services: [] },
          { services: [{ name: "a", extra: 1 }] },
        ]) {
          const err = failure(file, () => JSON.stringify(bad));
          expect(err.problems.join("\n")).toContain("IP_BACKUP_SUBJECTS_FILE");
          expect(err.problems.join("\n")).toContain("/etc/subjects.json");
        }
      });

      it("reads the fleecing storage (spec 081 D12)", () => {
        expect(
          loadConfig({ ...base, IP_BACKUP_FLEECING_STORAGE: "local-lvm" }).backup.fleecingStorage,
        ).toBe("local-lvm");
      });

      it("reads the size warning limit in units of 10^9 bytes, and 0 turns it off (spec 081 D8)", () => {
        expect(loadConfig({ ...base, IP_BACKUP_WARN_SIZE_GB: "50" }).backup.warnSizeBytes).toBe(
          50e9,
        );
        expect(
          loadConfig({ ...base, IP_BACKUP_WARN_SIZE_GB: "0" }).backup.warnSizeBytes,
        ).toBeNull();
      });

      describe("the skip file (spec 081)", () => {
        const skip = { ...base, IP_BACKUP_SKIP_FILE: "/etc/skip.json" };

        it("reads the entries as the baseline", () => {
          const list = [{ vmid: 101, disk: "scsi1", reason: "scratch disk" }];
          const c = loadConfig(skip, () => JSON.stringify(list));
          expect(c.backup.skipFile).toBe("/etc/skip.json");
          expect(c.backup.skipEntries).toEqual(list);
        });

        it("names the variable and the path for an unreadable, malformed or invalid file", () => {
          for (const read of [
            () => {
              throw new Error("nope");
            },
            () => "{not json",
            () => JSON.stringify([{ vmid: 101, disk: "/dev/sda", reason: "x" }]),
            () => JSON.stringify([{ vmid: 101, disk: "scsi1", reason: "" }]),
            () => JSON.stringify([{ vmid: 101, disk: "scsi1", reason: "x".repeat(201) }]),
            () => JSON.stringify([{ vmid: 0, disk: "scsi1", reason: "x" }]),
            () =>
              JSON.stringify([
                { vmid: 101, disk: "scsi1", reason: "a" },
                { vmid: 101, disk: "scsi1", reason: "b" },
              ]),
            () => JSON.stringify([{ vmid: 101, disk: "scsi1", reason: "x", extra: 1 }]),
          ]) {
            const text = failure(skip, read).problems.join("\n");
            expect(text).toContain("IP_BACKUP_SKIP_FILE");
            expect(text).toContain("/etc/skip.json");
          }
        });
      });
    });
  });
});
