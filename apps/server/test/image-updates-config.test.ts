// Spec 075 T011: image-update configuration (IP_IMAGE_UPDATES_FILE, IP_IMAGE_UPDATES) and its
// wiring into sources and the service. Files are read through the injected reader; no registry,
// forge or model is contacted.
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";
import { buildImageUpdatesWiring, DEMO_IMAGE_SOURCE_ID } from "../src/image-updates-wiring.js";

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
const FILE = "/etc/infra-plane/image-updates.json";
const withFile = (body: unknown, env: Env = {}) =>
  loadConfig({ ...base, IP_IMAGE_UPDATES_FILE: FILE, ...env }, () => JSON.stringify(body));
const problemsOf = (body: unknown, env: Env = {}): string => {
  try {
    withFile(body, env);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

const desiredEnv: Env = { IP_DESIRED_STATE: "fake" };
const registry = { id: "reg", adapter: "registry", desiredState: "demo-repo" };
const renovate = {
  id: "bot",
  adapter: "renovate-pr",
  repos: ["owner/repo"],
  desiredState: "demo-repo",
};
const githubEnv: Env = {
  IP_HISTORY_REPOS: "owner/repo",
  IP_GITHUB_TOKEN: ["placeholder", "token"].join("-"),
};

describe("image updates configuration", () => {
  it("is absent when nothing is set", () => {
    expect(loadConfig(base).imageUpdates).toBeNull();
  });

  it("parses sources with their defaults", () => {
    const c = withFile({ sources: [registry] }, desiredEnv);
    expect(c.imageUpdates).toMatchObject({
      source: "file",
      file: FILE,
      sources: [{ id: "reg", adapter: "registry", majors: "include", budget: 60, ignore: [] }],
    });
  });

  it("accepts IP_IMAGE_UPDATES=fake and refuses it in production or with a file", () => {
    expect(loadConfig({ ...base, IP_IMAGE_UPDATES: "fake" }).imageUpdates).toEqual({
      source: "fake",
    });
    expect(() => loadConfig({ ...base, IP_IMAGE_UPDATES: "fake", NODE_ENV: "production" })).toThrow(
      /IP_IMAGE_UPDATES: fake is not allowed when NODE_ENV=production/,
    );
    expect(() =>
      loadConfig({ ...base, IP_IMAGE_UPDATES: "fake", IP_IMAGE_UPDATES_FILE: FILE }),
    ).toThrow(
      /IP_IMAGE_UPDATES: not allowed together with IP_IMAGE_UPDATES_FILE.*docs\/image-updates\.md/,
    );
  });

  it("names the file, the source, the key and the page for each mistake", () => {
    expect(problemsOf({ sources: [{ id: "reg", adapter: "registry" }] }, desiredEnv)).toMatch(
      /IP_IMAGE_UPDATES_FILE: .*sources\[0\]: desiredState.*docs\/image-updates\.md/,
    );
    expect(problemsOf({ sources: [{ ...registry, extra: 1 }] }, desiredEnv)).toMatch(
      /sources\[0\]/,
    );
    expect(problemsOf({ sources: [registry, registry] }, desiredEnv)).toMatch(
      /duplicate source id/,
    );
    expect(problemsOf({ sources: [] })).toMatch(/list at least one source/);
    expect(() => loadConfig({ ...base, IP_IMAGE_UPDATES_FILE: FILE }, () => "{")).toThrow(
      /is not valid JSON/,
    );
  });

  it("needs the named desired-state source", () => {
    expect(problemsOf({ sources: [registry] })).toMatch(
      /sources\[0\] "reg": desiredState demo-repo.*IP_DESIRED_STATE/,
    );
    expect(problemsOf({ sources: [{ ...registry, desiredState: "other" }] }, desiredEnv)).toMatch(
      /desiredState other is not a source of the desired-state configuration/,
    );
  });

  it("checks registry credentials: both names, and both variables set", () => {
    const withCreds = (r: object, env: Env = {}) =>
      problemsOf({ sources: [{ ...registry, registries: [r] }] }, { ...desiredEnv, ...env });
    expect(withCreds({ host: "registry.example.internal", passwordEnv: "REG_PW" })).toMatch(
      /usernameEnv and passwordEnv go together/,
    );
    expect(
      withCreds({
        host: "registry.example.internal",
        usernameEnv: "REG_USER",
        passwordEnv: "REG_PW",
      }),
    ).toMatch(/usernameEnv REG_USER is not set/);
    const ok = withFile(
      {
        sources: [
          {
            ...registry,
            registries: [
              { host: "registry.example.internal", usernameEnv: "REG_USER", passwordEnv: "REG_PW" },
            ],
          },
        ],
      },
      { ...desiredEnv, REG_USER: "svc", REG_PW: ["placeholder", "pw"].join("-") },
    );
    expect(JSON.stringify(ok.imageUpdates)).not.toContain("placeholder-pw");
  });

  it("renovate-pr needs the history forge (IP_HISTORY_REPOS and a token)", () => {
    expect(problemsOf({ sources: [renovate] }, desiredEnv)).toMatch(
      /sources\[0\] "bot": adapter renovate-pr reads pull requests through the history forge.*IP_HISTORY_REPOS/,
    );
    expect(
      withFile({ sources: [renovate] }, { ...desiredEnv, ...githubEnv }).imageUpdates,
    ).not.toBeNull();
  });

  it("a bump repository must be one a change may target", () => {
    const bump = { repo: "owner/infra", base: "main" };
    expect(problemsOf({ sources: [{ ...registry, bump }] }, desiredEnv)).toMatch(
      /bump\.repo owner\/infra is not in IP_CHANGE_REPOS/,
    );
    const c = withFile(
      { sources: [{ ...registry, bump }] },
      { ...desiredEnv, IP_CHANGE_REPOS: "owner/infra", IP_GITHUB_TOKEN: "placeholder-write" },
    );
    expect(c.imageUpdates).not.toBeNull();
  });

  it("refuses a fake adapter in production", () => {
    expect(
      problemsOf({ sources: [{ id: "f", adapter: "fake" }] }, { NODE_ENV: "production" }),
    ).toMatch(/adapter fake is not allowed when NODE_ENV=production/);
  });
});

describe("image updates wiring", () => {
  // The fake source compares its deadline with the real time, so the clock is real.
  const clock = () => new Date();
  const deps = { store: createMemoryStore(), clock, llm: null, desired: [] };

  it("builds nothing without configuration", () => {
    expect(buildImageUpdatesWiring(loadConfig(base), deps)).toBeNull();
  });

  it("builds the demo source: three updates from fakes alone, and the job kind", async () => {
    const config = loadConfig({
      ...base,
      IP_IMAGE_UPDATES: "fake",
      IP_DESIRED_STATE: "fake",
      IP_FAKE_SOURCE: "true",
    });
    const { buildDesiredPorts } = await import("../src/drift-wiring.js");
    const w = buildImageUpdatesWiring(config, {
      ...deps,
      desired: buildDesiredPorts(config, { catalog: () => undefined }),
    });
    expect(w?.service.sourceInfo().map((s) => s.id)).toEqual([DEMO_IMAGE_SOURCE_ID]);
    expect(w?.job.id).toBe("image-updates.read");
    const check = await w?.service.read();
    expect(check?.findingIds).toHaveLength(3);
    const list = await w?.service.list();
    expect(list?.findings.map((f) => f.updateType)).toEqual(["major", "minor", "patch"]);
    expect(list?.findings.find((f) => f.updateType === "major")?.canBump).toBe(true);
    expect(list?.findings.find((f) => f.updateType === "minor")?.proposal?.number).toBe(12);
  });
});
