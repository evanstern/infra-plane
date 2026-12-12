// Spec 058 T009: deploy configuration (IP_DEPLOY_FILE, IP_DEPLOY) and its wiring into runners, the
// deploy service and the gate's stack family. Files are read through the injected reader; no runner
// is ever executed and no host, repository or tool is contacted.
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";
import { buildDeployWiring, seedDemoDeploys } from "../src/deploy-wiring.js";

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
const FILE = "/etc/infra-plane/deploy.json";
const DESIRED = { IP_DESIRED_STATE: "fake" } as const;
const clock = () => new Date("2026-12-12T00:00:00Z");

const withFile = (body: unknown, env: Env = DESIRED) =>
  loadConfig({ ...base, IP_DEPLOY_FILE: FILE, ...env }, () => JSON.stringify(body));
const problemsOf = (body: unknown, env: Env = DESIRED): string => {
  try {
    withFile(body, env);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

const ansible = {
  id: "play",
  kind: "ansible",
  stacks: ["docker-example-01/*"],
  playbook: "/srv/iac/deploy.yml",
  inventory: "/srv/iac/hosts.ini",
  extraVars: "stack={stack} host={host} revision={revision}",
  env: ["ANSIBLE_CONFIG"],
};
const compose = {
  id: "comp",
  kind: "compose",
  stacks: ["*/blog"],
  directory: "/srv/stacks/{stack}",
  transport: ["ssh", "-i", "{keyFile}", "{host}"],
  keyFile: "/etc/infra-plane/deploy-key",
};
const script = {
  id: "scr",
  kind: "script",
  stacks: ["*/*"],
  command: ["/srv/bin/deploy"],
  args: ["{host}", "{stack}", "{revision}"],
  dryRunArgs: ["--dry-run"],
};

describe("deploy configuration", () => {
  it("is absent when nothing is set", () => {
    expect(loadConfig(base).deploy).toBeNull();
  });

  it("parses runners of every kind and keeps their keys", () => {
    const c = withFile({
      runners: [ansible, compose, script, { id: "f", kind: "fake", stacks: ["*/x"] }],
    });
    expect(c.deploy).toEqual({
      source: "file",
      file: FILE,
      runners: [ansible, compose, script, { id: "f", kind: "fake", stacks: ["*/x"] }],
    });
  });

  it("a single token name becomes a list; the variable must be set", () => {
    const withToken = { ...script, tokenEnv: "DEPLOY_TOKEN" };
    expect(problemsOf({ runners: [withToken] })).toContain("tokenEnv DEPLOY_TOKEN is not set");
    const c = withFile({ runners: [withToken] }, { ...DESIRED, DEPLOY_TOKEN: "placeholder-token" });
    expect(c.deploy).toMatchObject({ runners: [{ tokenEnv: ["DEPLOY_TOKEN"] }] });
  });

  it("every problem names the file, the runner, the key and docs/deploy-runners.md", () => {
    const p = problemsOf({ runners: [{ ...ansible, playbook: undefined }] });
    for (const l of p.split("\n")) {
      expect(l).toContain("IP_DEPLOY_FILE");
      expect(l).toContain(FILE);
      expect(l).toContain("docs/deploy-runners.md");
    }
    expect(p).toContain('runners[0] "play": playbook is required');
  });

  it("refuses a missing directory, a missing script command and a stack glob with no slash", () => {
    expect(problemsOf({ runners: [{ ...compose, directory: undefined }] })).toContain(
      "directory is required",
    );
    expect(problemsOf({ runners: [{ ...script, command: undefined }] })).toContain(
      "command is required",
    );
    expect(problemsOf({ runners: [{ ...script, stacks: ["shop"] }] })).toContain(
      'stacks[0] "shop" must be a glob over <host>/<stack>',
    );
  });

  it("refuses keys a kind does not use, and unknown keys", () => {
    const p = problemsOf({
      runners: [{ ...compose, playbook: "x.yml", dryRunArgs: ["-n"] }],
    });
    expect(p).toContain("playbook is not used by kind compose");
    expect(p).toContain("dryRunArgs is not used by kind compose");
    expect(problemsOf({ runners: [{ ...script, token: "x" }] })).toMatch(/token/);
    expect(
      problemsOf({ runners: [{ id: "f", kind: "fake", stacks: ["*/x"], env: ["A"] }] }),
    ).toContain("env is not used by kind fake");
  });

  it("refuses bad ids, duplicates, kinds, deadlines, patterns and placeholders", () => {
    expect(problemsOf({ runners: [{ ...script, id: "bad id" }] })).toMatch(/id: must start/);
    expect(problemsOf({ runners: [script, { ...script }] })).toContain("duplicate runner id");
    expect(problemsOf({ runners: [{ ...script, kind: "salt" }] })).toMatch(
      /kind: must be "ansible", "compose", "script" or "fake"/,
    );
    expect(problemsOf({ runners: [{ ...script, deadlineSec: 0 }] })).toMatch(
      /deadlineSec: must be a whole number of seconds/,
    );
    expect(problemsOf({ runners: [{ ...script, redact: ["("] }] })).toContain(
      "redact[0] is not a valid regular expression",
    );
    expect(problemsOf({ runners: [{ ...script, args: ["{region}"] }] })).toContain(
      "{region} is not a placeholder",
    );
    expect(problemsOf({ runners: [{ ...script, args: ["{keyFile}"] }] })).toContain(
      "{keyFile} is used but keyFile is not set",
    );
    expect(problemsOf({ runners: [{ ...script, env: ["not a name"] }] })).toMatch(
      /environment variable name/,
    );
    expect(problemsOf({ runners: [] })).toContain("runners: must list at least one runner");
  });

  it("needs a desired-state source to read declared files from", () => {
    expect(problemsOf({ runners: [script] }, {})).toContain("set IP_DESIRED_STATE_FILE");
  });

  it("refuses a file that is not JSON or cannot be read, and kind fake in production", () => {
    expect(() => loadConfig({ ...base, IP_DEPLOY_FILE: FILE }, () => "{nope")).toThrow(
      /not valid JSON.*docs\/deploy-runners\.md/,
    );
    expect(() =>
      loadConfig({ ...base, IP_DEPLOY_FILE: FILE }, () => {
        throw new Error("EACCES");
      }),
    ).toThrow(/cannot be read/);
    expect(
      problemsOf(
        { runners: [{ id: "f", kind: "fake", stacks: ["*/x"] }] },
        { ...DESIRED, NODE_ENV: "production" },
      ),
    ).toContain("kind fake is not allowed when NODE_ENV=production");
  });

  it("IP_DEPLOY=fake selects the demo; with the file or in production it is refused", () => {
    expect(loadConfig({ ...base, IP_DEPLOY: "fake" }).deploy).toEqual({ source: "fake" });
    expect(() =>
      loadConfig({ ...base, IP_DEPLOY: "fake", IP_DEPLOY_FILE: FILE }, () => "{}"),
    ).toThrow(/choose one.*docs\/deploy-runners\.md/);
    expect(() => loadConfig({ ...base, IP_DEPLOY: "fake", NODE_ENV: "production" })).toThrow(
      /not allowed/,
    );
    expect(() => loadConfig({ ...base, IP_DEPLOY: "ansible" })).toThrow(/must be "fake"/);
  });
});

describe("deploy wiring", () => {
  const store = () => createMemoryStore();

  it("builds nothing when nothing is configured", () => {
    expect(buildDeployWiring(loadConfig(base), { store: store(), clock })).toBeNull();
  });

  it("builds a runner of each kind and serves each stack from the first matching glob", () => {
    const config = withFile({ runners: [ansible, compose, script] });
    const w = buildDeployWiring(config, { store: store(), clock });
    expect(w?.runners.runnerFor("docker-example-01", "shop")?.describe()).toMatchObject({
      id: "play",
      kind: "ansible",
      previews: ["check-diff"],
    });
    expect(w?.runners.runnerFor("docker-example-02", "blog")?.describe()).toMatchObject({
      id: "comp",
      kind: "compose",
      previews: ["compose-diff"],
    });
    expect(w?.runners.runnerFor("docker-example-02", "other")?.describe()).toMatchObject({
      id: "scr",
      kind: "script",
      previews: ["dry-run"],
    });
  });

  it("the plan's command line shows the argument vector and never a secret", () => {
    const config = withFile({ runners: [ansible] });
    const w = buildDeployWiring(config, { store: store(), clock });
    const line = w?.runners.runnerFor("docker-example-01", "shop")?.commandLine({
      host: "docker-example-01",
      stack: "shop",
      revision: "abc123",
      previousRevision: null,
      kind: "deploy",
    });
    expect(line).toContain("ansible-playbook /srv/iac/deploy.yml");
    expect(line).toContain("stack=shop host=docker-example-01 revision=abc123");
  });

  it("the demo has a working runner for the shop and a failing one for the proxy", () => {
    const w = buildDeployWiring(loadConfig({ ...base, ...DESIRED, IP_DEPLOY: "fake" }), {
      store: store(),
      clock,
    });
    expect(w?.runners.runnerFor("docker-example-01", "shop")?.describe().id).toBe("demo-runner");
    expect(w?.runners.runnerFor("docker-example-01", "proxy")?.describe().id).toBe(
      "demo-failing-runner",
    );
    expect(w?.runners.runnerFor("docker-example-01", "blog")).toBeNull();
  });

  it("seeds one earlier deploy per demo stack, once", async () => {
    const config = loadConfig({ ...base, ...DESIRED, IP_DEPLOY: "fake" });
    const w = buildDeployWiring(config, { store: store(), clock });
    if (!w) throw new Error("expected wiring");
    await seedDemoDeploys(config, w.service, clock);
    await seedDemoDeploys(config, w.service, clock);
    expect(await w.service.list("docker-example-01", "shop")).toMatchObject([
      { revision: "demo-shop-rev-1", outcome: "succeeded", previousRevision: null },
    ]);
    expect(await w.service.list("docker-example-01", "proxy")).toHaveLength(1);
    // Nothing is seeded outside the demo.
    const real = withFile({ runners: [script] });
    const r = buildDeployWiring(real, { store: store(), clock });
    await seedDemoDeploys(real, r?.service as never, clock);
    expect(await r?.service.list("docker-example-01", "shop")).toEqual([]);
  });

  it("stack info names the runner and the revision the source declares", async () => {
    const config = loadConfig({ ...base, ...DESIRED, IP_DEPLOY: "fake" });
    const w = buildDeployWiring(config, { store: store(), clock });
    expect(await w?.service.info("docker-example-01", "shop")).toEqual({
      runner: { id: "demo-runner", kind: "fake", previews: ["compose-diff", "check-diff"] },
      declaredRevision: "demo-shop-rev-2",
      history: true,
    });
    expect(await w?.service.info("docker-example-01", "blog")).toEqual({
      runner: null,
      declaredRevision: null,
      history: null,
    });
  });
});
