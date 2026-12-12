// Spec 057 T008: secrets configuration (IP_SECRETS_FILE, IP_SECRETS) and its wiring into the
// secrets service. Files are read through the injected reader; no manager or repository is ever
// contacted.
import { createDemoDesiredState } from "@infra-plane/desired-fake";
import { describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";
import { buildSecrets } from "../src/secrets-wiring.js";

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
const FILE = "/etc/infra-plane/secrets.json";
const DESIRED = { IP_DESIRED_STATE: "fake" } as const;
const clock = () => new Date("2026-12-12T00:00:00Z");

const withFile = (body: unknown, env: Env = {}) =>
  loadConfig({ ...base, IP_SECRETS_FILE: FILE, ...env }, () => JSON.stringify(body));
const problemsOf = (body: unknown, env: Env = {}): string => {
  try {
    withFile(body, env);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

const refs = {
  id: "refs",
  adapter: "stack-refs",
  keyPatterns: ["*_PASS"],
  secretPaths: ["/srv/s"],
};
const vault = { id: "vault", adapter: "vaultwarden", url: "http://bw.example.internal:8087" };

describe("secrets configuration", () => {
  it("is absent when nothing is set", () => {
    expect(loadConfig(base).secrets).toBeNull();
  });

  it("parses sources, mappings and rotation rules; a rule's runbook defaults to null", () => {
    const c = withFile(
      {
        sources: [refs, { ...vault, tokenEnv: "BW_TOKEN" }],
        mappings: [{ ref: "*/*", entry: "{stack}/{kebab}" }],
        rotation: [
          { match: "shop/*", rotateEveryDays: 180, runbook: "https://example.internal/rb" },
          { match: "*", rotateEveryDays: 365 },
        ],
      },
      { ...DESIRED, BW_TOKEN: "placeholder-token" },
    );
    expect(c.secrets).toEqual({
      source: "file",
      file: FILE,
      sources: [refs, { ...vault, tokenEnv: "BW_TOKEN" }],
      mappings: [{ ref: "*/*", entry: "{stack}/{kebab}" }],
      rotation: [
        { match: "shop/*", rotateEveryDays: 180, runbook: "https://example.internal/rb" },
        { match: "*", rotateEveryDays: 365, runbook: null },
      ],
    });
  });

  it("every problem names the file, the key and docs/secrets.md", () => {
    const p = problemsOf({ sources: [{ ...vault, url: undefined }] });
    for (const l of p.split("\n")) {
      expect(l).toContain("IP_SECRETS_FILE");
      expect(l).toContain(FILE);
      expect(l).toContain("docs/secrets.md");
    }
    expect(p).toContain('sources[0] "vault": url is required');
  });

  it("refuses an unset token variable without naming a value", () => {
    expect(problemsOf({ sources: [{ ...vault, tokenEnv: "BW_TOKEN" }] })).toContain(
      "tokenEnv BW_TOKEN is not set",
    );
  });

  it("refuses stack-refs without desired-state sources, and keys an adapter does not use", () => {
    expect(problemsOf({ sources: [refs] })).toContain("adapter stack-refs reads the desired-state");
    const p = problemsOf({ sources: [{ ...vault, keyPatterns: ["*"], secretPaths: ["/x"] }] });
    expect(p).toContain("keyPatterns is not used by adapter vaultwarden");
    expect(p).toContain("secretPaths is not used by adapter vaultwarden");
    expect(
      problemsOf({ sources: [{ ...refs, url: "http://x.example.internal" }] }, DESIRED),
    ).toContain("url is not used by adapter stack-refs");
  });

  it("refuses bad ids, duplicates, unknown adapters, unknown keys and bad rules", () => {
    expect(problemsOf({ sources: [{ ...vault, id: "bad id" }] })).toMatch(/id: must start/);
    expect(problemsOf({ sources: [vault, { ...vault }] })).toContain("duplicate source id");
    expect(problemsOf({ sources: [{ ...vault, adapter: "vault" }] })).toMatch(
      /adapter: must be "stack-refs", "vaultwarden" or "fake"/,
    );
    expect(problemsOf({ sources: [{ ...vault, password: "x" }] })).toMatch(/password/);
    expect(
      problemsOf({ sources: [vault], rotation: [{ match: "*", rotateEveryDays: 0 }] }),
    ).toMatch(/rotation\.0\.rotateEveryDays: must be a whole number of days/);
    expect(problemsOf({ sources: [] })).toContain("sources: must list at least one source");
  });

  it("refuses a file that is not JSON or cannot be read, and adapter fake in production", () => {
    expect(() => loadConfig({ ...base, IP_SECRETS_FILE: FILE }, () => "{nope")).toThrow(
      /not valid JSON.*docs\/secrets\.md/,
    );
    expect(() =>
      loadConfig({ ...base, IP_SECRETS_FILE: FILE }, () => {
        throw new Error("EACCES");
      }),
    ).toThrow(/cannot be read/);
    expect(
      problemsOf({ sources: [{ id: "f", adapter: "fake" }] }, { NODE_ENV: "production" }),
    ).toContain("adapter fake is not allowed when NODE_ENV=production");
  });

  it("IP_SECRETS=fake selects the demo; with the file or in production it is refused", () => {
    expect(loadConfig({ ...base, IP_SECRETS: "fake" }).secrets).toEqual({ source: "fake" });
    expect(() =>
      loadConfig({ ...base, IP_SECRETS: "fake", IP_SECRETS_FILE: FILE }, () => "{}"),
    ).toThrow(/choose one/);
    expect(() => loadConfig({ ...base, IP_SECRETS: "fake", NODE_ENV: "production" })).toThrow(
      /not allowed/,
    );
    expect(() => loadConfig({ ...base, IP_SECRETS: "vault" })).toThrow(/must be "fake"/);
  });
});

describe("secrets wiring", () => {
  const options = { clock, desired: () => [createDemoDesiredState()], catalog: () => undefined };

  it("builds nothing when nothing is configured", () => {
    expect(buildSecrets(loadConfig(base), options)).toBeNull();
  });

  it("builds the demo: every state a source read can give, one inline-value finding", async () => {
    const svc = buildSecrets(loadConfig({ ...base, IP_SECRETS: "fake" }), options);
    const inv = await svc?.inventory();
    expect(inv?.rows.map((r) => [r.name, r.state])).toEqual([
      ["db-password", "overdue"],
      ["api-key", "due"],
      ["ADMIN_PASSWORD", "unmanaged"],
      ["CACHE_TOKEN", "unmanaged"],
      ["legacy-token", "unknown"],
      ["backup-token", "no-rule"],
      ["session-secret", "fresh"],
    ]);
    expect(inv?.rows.filter((r) => r.findings.includes("inline-value"))).toHaveLength(1);
    expect(inv?.sources).toMatchObject([{ id: "secrets-demo", reachable: true }]);
  });

  it("builds a file configuration: an unreachable manager is a source error, not a crash", async () => {
    const config = withFile({ sources: [{ ...vault, url: "http://127.0.0.1:9" }] });
    const inv = await buildSecrets(config, options)?.inventory();
    expect(inv?.sources[0]).toMatchObject({ id: "vault", reachable: false });
  });
});
