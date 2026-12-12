// Spec 071 T003: IP_MCP_SOURCES_FILE and its wiring into the Q&A sources. The file is read
// through the injected reader; no server is ever contacted.
import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";
import { buildQaPorts } from "../src/qa-wiring.js";

const base: Env = {
  IP_PUBLIC_URL: "http://localhost:8080",
  IP_DATABASE_URL: "postgres://ip:ip-db-pass@db.example.internal/ip",
  IP_SESSION_SECRET: "s3cr3t-value-that-is-long-enough-123456",
  IP_OIDC_ISSUER: "https://id.example.internal",
  IP_OIDC_CLIENT_ID: "infra-plane",
  IP_OIDC_CLIENT_SECRET: "client-secret-value",
  IP_OIDC_OPERATOR_GROUP: "ops",
  IP_HYPERVISOR: "fake",
};
const FILE = "/etc/infra-plane/mcp-sources.json";
const TOKEN = "notes-token-value-123";
const env: Env = { IP_TEST_NOTES_TOKEN: TOKEN };

const entry = {
  name: "memory",
  url: "https://memory.example.internal/mcp",
  tokenEnv: "IP_TEST_NOTES_TOKEN",
  kind: "document",
  personal: true,
};
const load = (sources: unknown, extra: Env = env, read?: (p: string) => string) =>
  loadConfig(
    { ...base, IP_MCP_SOURCES_FILE: FILE, ...extra },
    read ?? ((p) => (p === FILE ? JSON.stringify(sources) : "")),
  );
const problemsOf = (sources: unknown, extra: Env = env): string => {
  try {
    load(sources, extra);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

describe("MCP sources configuration", () => {
  it("is empty when unset", () => {
    expect(loadConfig(base).mcpSources).toEqual([]);
  });

  it("reads entries, with optional limits, and the token from its variable", () => {
    const c = load([{ ...entry, maxResults: 5, timeoutMs: 2500 }]);
    expect(c.mcpSources).toEqual([{ ...entry, maxResults: 5, timeoutMs: 2500, token: TOKEN }]);
  });

  it("reads the token from <tokenEnv>_FILE as a secret file", () => {
    const c = load([entry], { IP_TEST_NOTES_TOKEN_FILE: "/run/secrets/notes" }, (p) =>
      p === FILE ? JSON.stringify([entry]) : `${TOKEN}\n`,
    );
    expect(c.mcpSources[0]?.token).toBe(TOKEN);
  });

  it("names the variable, never the value, when the token variable is missing", () => {
    const p = problemsOf([entry], {});
    expect(p).toContain("tokenEnv IP_TEST_NOTES_TOKEN is not set");
    expect(p).toContain('"memory"');
  });

  it("refuses setting both the variable and its _FILE twin", () => {
    expect(problemsOf([entry], { ...env, IP_TEST_NOTES_TOKEN_FILE: "/x" })).toContain(
      "set either IP_TEST_NOTES_TOKEN or IP_TEST_NOTES_TOKEN_FILE, not both",
    );
  });

  it("refuses duplicate names, built-in names and the demo name", () => {
    expect(problemsOf([entry, entry])).toContain("duplicate source name");
    expect(problemsOf([{ ...entry, name: "akashic" }])).toContain("used by a built-in source");
    expect(problemsOf([{ ...entry, name: "storage" }])).toContain("used by a built-in source");
    // `new` is the address of the Add engine form (spec 082 D10), so no engine may take it.
    expect(problemsOf([{ ...entry, name: "new" }])).toContain("reserved for the Add engine");
    expect(problemsOf([{ ...entry, name: "new" }])).toContain("engine-name-reserved");
    expect(() => load([{ ...entry, name: "notes" }], { ...env, IP_FAKE_SOURCE: "true" })).toThrow(
      /IP_FAKE_SOURCE/,
    );
  });

  it("refuses bad shapes, naming the entry and the key, without echoing values", () => {
    const p = problemsOf([
      { ...entry, url: "ftp://x", personal: "yes", tokenEnv: `not a name ${TOKEN}`, extra: 1 },
    ]);
    expect(p).toContain('[0] "memory"');
    expect(p).toContain("url");
    expect(p).toContain("personal");
    expect(p).not.toContain(TOKEN);
  });

  it("refuses a file that is not JSON or is empty", () => {
    expect(() => load(null, env, () => "{nope")).toThrow(/is not valid JSON/);
    expect(problemsOf([])).toContain("at least one source");
  });

  it("registers each entry as a context source, after the hypervisor-free documents", () => {
    const qa = buildQaPorts(load([entry]), createFakeHypervisor());
    const mcp = qa.sources.find((s) => s.name === "memory");
    expect(mcp?.capabilities()).toEqual({
      currentVersion: true,
      versionBasis: "as-indexed",
      kind: "document",
      personal: true,
    });
  });

  it("adds the fake as a personal source named notes under IP_FAKE_SOURCE", async () => {
    const qa = buildQaPorts(
      loadConfig({ ...base, IP_FAKE_SOURCE: "true", IP_LLM_KIND: "fake" }),
      createFakeHypervisor(),
    );
    const notes = qa.sources.find((s) => s.name === "notes");
    expect(notes?.capabilities().personal).toBe(true);
    const hits = await notes?.search("spare disk", new Date(Date.now() + 3000));
    expect(hits?.map((h) => h.id)).toEqual(["note-spare"]);
  });
});
