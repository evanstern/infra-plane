// Spec 061 T011: log store configuration (IP_LOGS_FILE, IP_LOGS) and its wiring into the log
// service and the Q&A sources. The file is read through the injected reader; no store, model or
// host is ever contacted.
import { createInventoryService } from "@infra-plane/core";
import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";
import { buildLogs, withLogsSource } from "../src/logs-wiring.js";
import { buildQaPorts } from "../src/qa-wiring.js";
import { buildRuntime } from "../src/runtime-wiring.js";

const base: Env = {
  IP_PUBLIC_URL: "http://localhost:8080",
  IP_DATABASE_URL: "postgres://ip:ip-db-pass@db.example.internal/ip",
  IP_SESSION_SECRET: "s3cr3t-value-that-is-long-enough-123456",
  IP_OIDC_ISSUER: "https://id.example.internal",
  IP_OIDC_CLIENT_ID: "infra-plane",
  IP_OIDC_CLIENT_SECRET: "client-secret-value",
  IP_OIDC_OPERATOR_GROUP: "ops",
  IP_HYPERVISOR: "fake",
  // The app-docs source is on by default (spec 096); these cases count the sources.
  IP_APP_DOCS: "off",
};

const FILE = "/etc/infra-plane/logs.json";
const withFile = (file: unknown, env: Env = {}) =>
  loadConfig({ ...base, IP_LOGS_FILE: FILE, ...env }, () => JSON.stringify(file));
const problemsOf = (file: unknown, env: Env = {}): string => {
  try {
    withFile(file, env);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

const loki = {
  store: {
    kind: "loki",
    name: "logs",
    url: "https://loki.example.internal",
    tokenEnv: "IP_TEST_LOGS_TOKEN",
    retentionDays: 30,
  },
  labels: { host: "host", container: "container_name", project: "compose_project" },
  limits: { uiLines: 200 },
};
const creds: Env = { IP_TEST_LOGS_TOKEN: "logs-token-value" };

describe("log store configuration", () => {
  it("is absent when nothing is set", () => {
    expect(loadConfig(base).logs).toBeNull();
  });

  it("parses the file; the config holds variable names, never credentials", () => {
    const c = withFile(loki, creds);
    expect(c.logs?.source).toBe("file");
    if (c.logs?.source !== "file") throw new Error("unreachable");
    expect(c.logs.file).toBe(FILE);
    expect(c.logs.config.store).toMatchObject({ kind: "loki", name: "logs" });
    expect(c.logs.config.limits?.uiLines).toBe(200);
    expect(JSON.stringify(c)).not.toContain("logs-token-value");
  });

  it("refuses a store without a usable url, kind fake in a file, and incomplete credentials", () => {
    expect(problemsOf({ store: { kind: "loki", name: "logs" } })).toContain("url is required");
    expect(problemsOf({ store: { kind: "loki", name: "logs", url: "ftp://x" } })).toContain(
      "url must be an http(s) URL",
    );
    expect(problemsOf({ store: { kind: "fake", name: "logs" } })).toContain("IP_LOGS=fake");
    expect(
      problemsOf({
        store: { ...loki.store, tokenEnv: undefined, usernameEnv: "IP_TEST_LOGS_USER" },
      }),
    ).toContain("usernameEnv and passwordEnv must be set together");
    expect(
      problemsOf({ store: { ...loki.store, usernameEnv: "U", passwordEnv: "P" } }, creds),
    ).toContain("tokenEnv is not used with usernameEnv and passwordEnv");
  });

  it("refuses an env variable that is not set, by variable name only", () => {
    const p = problemsOf(loki);
    expect(p).toContain("tokenEnv IP_TEST_LOGS_TOKEN is not set");
    expect(p).not.toContain("logs-token-value");
  });

  it("refuses an unknown kind, a bad limit, and a file that is not JSON or cannot be read", () => {
    expect(problemsOf({ store: { kind: "elastic", name: "logs", url: "http://x" } })).toMatch(
      /kind/,
    );
    expect(problemsOf({ ...loki, limits: { uiLines: 0 } }, creds)).toMatch(/limits/);
    expect(() => loadConfig({ ...base, IP_LOGS_FILE: FILE }, () => "{nope")).toThrow(
      /not valid JSON/,
    );
    expect(() =>
      loadConfig({ ...base, IP_LOGS_FILE: FILE }, () => {
        throw new Error("EACCES");
      }),
    ).toThrow(/cannot be read/);
  });

  it("IP_LOGS=fake selects the demo store; with the file or in production it is refused", () => {
    expect(loadConfig({ ...base, IP_LOGS: "fake" }).logs).toEqual({ source: "fake" });
    expect(() => loadConfig({ ...base, IP_LOGS: "fake", IP_LOGS_FILE: FILE }, () => "{}")).toThrow(
      /choose one/,
    );
    expect(() => loadConfig({ ...base, IP_LOGS: "fake", NODE_ENV: "production" })).toThrow(
      /not allowed/,
    );
    expect(() => loadConfig({ ...base, IP_LOGS: "loki" })).toThrow(/must be "fake"/);
  });
});

describe("log wiring", () => {
  const clock = () => new Date();

  it("builds nothing when no store is configured", () => {
    expect(buildLogs(loadConfig(base), { clock })).toBeNull();
  });

  it("IP_LOGS=fake builds the demo store and the demo model drafts a query", async () => {
    const config = loadConfig({ ...base, IP_LOGS: "fake", IP_RUNTIME: "fake" });
    const runtime = buildRuntime(config, { clock })?.inventory;
    const inventory = createInventoryService(createFakeHypervisor(), { clock });
    await inventory.refreshNow();
    await runtime?.refreshNow();
    const built = buildLogs(config, { clock, inventory, ...(runtime ? { runtime } : {}) });
    if (!built) throw new Error("no logs");
    expect(built.fakes).toHaveLength(1);
    expect(built.service.view()).toMatchObject({ configured: true, kind: "fake" });
    expect(built.service.draftAvailable).toBe(true);
    const page = await built.service.query({
      entities: ["stack:docker-example-01/shop"],
      terms: ["error"],
      window: "24h",
    });
    expect(page.lines.length).toBeGreaterThan(0);
    const draft = await built.service.draft({
      question: "errors from the shop stack in the last hour",
    });
    expect(draft.kind).toBe("logs");
    expect(draft.query).toMatchObject({
      entities: ["stack:docker-example-01/shop"],
      terms: ["error"],
      window: "1h",
    });
    expect(draft.unplaced).toEqual([]);
  });

  it("a file builds the adapter its kind names, reading the credential from the environment", () => {
    const loki = withFile(
      { store: { kind: "loki", name: "logs-a", url: "http://loki.example.internal" } },
      {},
    );
    expect(buildLogs(loki, { clock })?.service.view()).toMatchObject({
      name: "logs-a",
      language: "LogQL",
    });
    const victoria = withFile({
      store: { kind: "victorialogs", name: "logs-b", url: "http://vl.example.internal" },
    });
    expect(buildLogs(victoria, { clock })?.service.view()).toMatchObject({
      name: "logs-b",
      language: "LogsQL",
    });
  });

  it("an unset variable at build time refuses by variable name only", () => {
    const config = withFile({ store: { ...loki.store, tokenEnv: "IP_TEST_LOGS_TOKEN" } }, creds);
    expect(() => buildLogs(config, { clock, env: {} })).toThrow(/IP_TEST_LOGS_TOKEN/);
    try {
      buildLogs(config, { clock, env: {} });
    } catch (err) {
      expect(String(err)).not.toContain("logs-token-value");
    }
  });

  it("feeds the Q&A sources a live logs source; absent without a service", () => {
    const config = loadConfig({ ...base, IP_LOGS: "fake" });
    const built = buildLogs(config, { clock });
    if (!built) throw new Error("no logs");
    const hv = createFakeHypervisor();
    const qa = withLogsSource(buildQaPorts(config, hv), built, {
      clock,
      uiBaseUrl: "http://localhost:8080",
    });
    expect(qa.sources.map((s) => s.name)).toEqual(["hypervisor", "logs"]);
    expect(qa.sources[1]?.capabilities().kind).toBe("live");
    expect(
      withLogsSource(buildQaPorts(loadConfig(base), hv), null, { clock }).sources,
    ).toHaveLength(1);
  });
});
