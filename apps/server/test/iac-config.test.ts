// Spec 073 T009: IaC configuration (IP_IAC_FILE, IP_IAC) and its wiring into runners, the
// drift-check service and the reconciler. Files are read through the injected reader; no tool is
// ever run and no repository or host is contacted.
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";
import { buildDriftChecks, buildIacRunners } from "../src/iac-wiring.js";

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
const FILE = "/etc/infra-plane/iac.json";
// The IaC runners compare their deadline with the real time, so the clock is real.
const clock = () => new Date();

const withFile = (body: unknown, env: Env = {}) =>
  loadConfig({ ...base, IP_IAC_FILE: FILE, ...env }, () => JSON.stringify(body));
const problemsOf = (body: unknown, env: Env = {}): string => {
  try {
    withFile(body, env);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

const terraform = {
  id: "network",
  adapter: "terraform",
  root: "/srv/iac/network",
  binary: "tofu",
  varFiles: ["prod.tfvars"],
  env: ["PROVIDER_TOKEN"],
  timeoutSec: 120,
};

describe("IaC configuration", () => {
  it("is absent when nothing is set", () => {
    expect(loadConfig(base).iac).toBeNull();
  });

  it("parses workspaces and reconcile keys, keeping every key", () => {
    const c = withFile(
      {
        workspaces: [terraform, { id: "demo", adapter: "fake" }],
        reconcile: ["docker-example-01/shop"],
      },
      { IP_DEPLOY: "fake", IP_DESIRED_STATE: "fake" },
    );
    expect(c.iac).toEqual({
      source: "file",
      file: FILE,
      workspaces: [terraform, { id: "demo", adapter: "fake" }],
      reconcile: ["docker-example-01/shop"],
      profiles: [],
      terraform: { apply: false },
    });
  });

  it("IP_IAC=fake is the demo; it is refused in production and with a file", () => {
    expect(loadConfig({ ...base, IP_IAC: "fake" }).iac).toEqual({ source: "fake" });
    expect(() => loadConfig({ ...base, IP_IAC: "fake", NODE_ENV: "production" })).toThrow(
      /IP_IAC: fake is not allowed when NODE_ENV=production/,
    );
    expect(() => loadConfig({ ...base, IP_IAC: "fake", IP_IAC_FILE: FILE }, () => "{}")).toThrow(
      /IP_IAC: not allowed together with IP_IAC_FILE.*docs\/iac-runners\.md/,
    );
  });

  it("every problem names the file, the workspace, the key and the doc page", () => {
    const p = problemsOf({ workspaces: [{ ...terraform, root: undefined }] });
    for (const l of p.split("\n")) {
      expect(l).toContain("IP_IAC_FILE");
      expect(l).toContain(FILE);
      expect(l).toContain("docs/iac-runners.md");
    }
    expect(p).toContain('workspaces[0] "network": root is required');
  });

  it("refuses unknown keys, keys an adapter does not use, bad ids, binaries and timeouts", () => {
    expect(problemsOf({ workspaces: [{ ...terraform, token: "x" }] })).toMatch(/token/);
    expect(problemsOf({ workspaces: [{ id: "f", adapter: "fake", root: "/x" }] })).toContain(
      "root is not used by adapter fake",
    );
    expect(problemsOf({ workspaces: [{ ...terraform, id: "bad id" }] })).toMatch(/id: must start/);
    expect(problemsOf({ workspaces: [terraform, { ...terraform }] })).toContain(
      "duplicate workspace id",
    );
    expect(problemsOf({ workspaces: [{ ...terraform, adapter: "pulumi" }] })).toMatch(
      /adapter: must be "terraform" or "fake"/,
    );
    expect(problemsOf({ workspaces: [{ ...terraform, binary: "-evil" }] })).toMatch(/binary/);
    expect(problemsOf({ workspaces: [{ ...terraform, binary: "tofu --x" }] })).toMatch(/binary/);
    expect(problemsOf({ workspaces: [{ ...terraform, timeoutSec: 0 }] })).toMatch(
      /timeoutSec: must be a whole number of seconds/,
    );
    expect(problemsOf({ workspaces: [{ ...terraform, env: ["not a name"] }] })).toMatch(
      /environment variable name/,
    );
    expect(problemsOf({})).toContain("list at least one workspace, or a reconcile entry");
    expect(problemsOf("nope")).toBeTruthy();
  });

  it("a fake workspace is refused in production", () => {
    expect(
      problemsOf({ workspaces: [{ id: "f", adapter: "fake" }] }, { NODE_ENV: "production" }),
    ).toContain("adapter fake is not allowed when NODE_ENV=production");
  });

  it("reconcile keys must be host/stack and need deploy runners; the problem names drift-checks.md", () => {
    const bad = problemsOf({ workspaces: [terraform], reconcile: ["shop"] });
    expect(bad).toContain("reconcile[0]: must be host/stack");
    expect(bad).toContain("docs/drift-checks.md");
    const noDeploy = problemsOf({ workspaces: [terraform], reconcile: ["docker-example-01/shop"] });
    expect(noDeploy).toContain("needs deploy runners");
    expect(noDeploy).toContain("docs/drift-checks.md");
  });

  it("a file that is not JSON, or cannot be read, names the file", () => {
    expect(() => loadConfig({ ...base, IP_IAC_FILE: FILE }, () => "{nope")).toThrow(
      /IP_IAC_FILE: .*is not valid JSON/,
    );
    expect(() =>
      loadConfig({ ...base, IP_IAC_FILE: FILE }, () => {
        throw new Error("EACCES");
      }),
    ).toThrow(/IP_IAC_FILE: .*cannot be read/);
  });
});

// Spec 076 T011: provisioning profiles and the terraform apply keys of the IaC file.
const profile = {
  id: "web-vm",
  label: "Web VM",
  workspace: "network",
  repo: "example/infra",
  path: "vms/{name}.tf",
  template: "templates/vm.tf.tmpl",
  fields: [{ name: "name", type: "string" }],
};
const forgeEnv: Env = { IP_CHANGE_REPOS: "example/infra", IP_GITHUB_TOKEN: "gh-token-for-tests" };

describe("IaC file provisioning keys (spec 076)", () => {
  it("parses profiles with defaults and the terraform keys", () => {
    const c = withFile(
      {
        workspaces: [{ ...terraform, applyTimeoutSec: 900, copyExclude: [".git", ".terraform"] }],
        terraform: { apply: true, planTtlSec: 600, planDir: "/var/lib/infra-plane/plans" },
        profiles: [profile],
      },
      forgeEnv,
    );
    expect(c.iac).toMatchObject({
      source: "file",
      terraform: { apply: true, planTtlSec: 600, planDir: "/var/lib/infra-plane/plans" },
    });
    const file = c.iac?.source === "file" ? c.iac : null;
    expect(file?.workspaces[0]).toMatchObject({
      applyTimeoutSec: 900,
      copyExclude: [".git", ".terraform"],
    });
    expect(file?.profiles[0]).toMatchObject({
      id: "web-vm",
      base: "main",
      format: "hcl",
      workspacePath: "",
    });
  });

  it("a bad profile names the key, the profile and docs/provisioning.md", () => {
    const p = problemsOf(
      { workspaces: [terraform], profiles: [{ ...profile, path: "vms/fixed.tf" }] },
      forgeEnv,
    );
    expect(p).toContain('profiles[0] "web-vm": path: path holds {name}');
    expect(p).toContain("IP_IAC_FILE");
    expect(p).toContain("docs/provisioning.md");
    expect(problemsOf({ workspaces: [terraform], profiles: [{ id: "x" }] }, forgeEnv)).toContain(
      "profiles[0]",
    );
    expect(
      problemsOf({ workspaces: [terraform], profiles: [{ ...profile, apply: true }] }, forgeEnv),
    ).toContain("docs/provisioning.md");
  });

  it("refuses a profile on an unknown workspace, outside the change repositories, or listed twice", () => {
    expect(
      problemsOf(
        { workspaces: [terraform], profiles: [{ ...profile, workspace: "nope" }] },
        forgeEnv,
      ),
    ).toContain('profiles[0] "web-vm": workspace "nope" is not a workspace of this file');
    const repo = problemsOf(
      { workspaces: [terraform], profiles: [{ ...profile, repo: "other/repo" }] },
      forgeEnv,
    );
    expect(repo).toContain("IP_CHANGE_REPOS");
    expect(repo).toContain("docs/provisioning.md");
    expect(problemsOf({ workspaces: [terraform], profiles: [profile] })).toContain(
      "IP_CHANGE_REPOS",
    );
    expect(
      problemsOf({ workspaces: [terraform], profiles: [profile, profile] }, forgeEnv),
    ).toContain("listed twice");
  });

  it("refuses terraform keys that are not valid", () => {
    expect(
      problemsOf({ workspaces: [terraform], terraform: { apply: "yes" } }, forgeEnv),
    ).toContain("terraform.apply");
    expect(
      problemsOf({ workspaces: [terraform], terraform: { planTtlSec: 0 } }, forgeEnv),
    ).toContain("terraform.planTtlSec");
    expect(
      problemsOf({ workspaces: [{ id: "f", adapter: "fake", applyTimeoutSec: 5 }] }),
    ).toContain("applyTimeoutSec is not used by adapter fake");
    expect(
      problemsOf({ workspaces: [{ ...terraform, copyExclude: ["a/b"] }] }, forgeEnv),
    ).toContain("copyExclude");
  });

  it("a runner applies only when the file says terraform.apply", () => {
    const off = withFile({ workspaces: [terraform] });
    expect(buildIacRunners(off)[0]?.describe().capabilities?.apply).toBe(false);
    const on = withFile({ workspaces: [terraform], terraform: { apply: true } });
    expect(buildIacRunners(on)[0]?.describe().capabilities?.apply).toBe(true);
  });
});

describe("IaC wiring", () => {
  it("builds nothing without configuration", () => {
    const config = loadConfig(base);
    expect(buildIacRunners(config)).toEqual([]);
    expect(
      buildDriftChecks(config, { store: createMemoryStore(), clock, gate: gateStub }),
    ).toBeNull();
  });

  it("the demo is one runner with an in-sync and a drifted workspace", async () => {
    const config = loadConfig({ ...base, IP_IAC: "fake" });
    const runners = buildIacRunners(config);
    expect(runners.map((r) => r.describe().workspaces.map((w) => w.id))).toEqual([
      ["network", "compute"],
    ]);
    const w = buildDriftChecks(config, { store: createMemoryStore(), clock, gate: gateStub });
    expect(w?.job.id).toBe("drift.check");
    const check = await w?.service.run();
    expect(check?.workspaces.map((x) => [x.id, x.state])).toEqual([
      ["network", "in-sync"],
      ["compute", "drifted"],
    ]);
    expect(check?.workspaces[1]?.resources[0]?.attributes).toEqual(["memory", "tags"]);
  });

  it("a file builds one terraform runner and one fake runner; a missing binary is a failed workspace, not a start-up error", async () => {
    const config = withFile({
      workspaces: [
        { ...terraform, root: "/nonexistent/example", binary: "tofu" },
        { id: "demo", adapter: "fake" },
      ],
    });
    const runners = buildIacRunners(config, { env: { PATH: "/nonexistent" } });
    expect(runners.map((r) => r.describe().kind)).toEqual(["terraform", "fake"]);
    const w = buildDriftChecks(config, { store: createMemoryStore(), clock, gate: gateStub });
    const check = await w?.service.run();
    expect(check?.workspaces.map((x) => [x.id, x.state])).toEqual([
      ["network", "failed"],
      ["demo", "in-sync"],
    ]);
  });

  it("reconcile keys from the file are the reconciler's config", async () => {
    const config = withFile(
      { workspaces: [{ id: "demo", adapter: "fake" }], reconcile: ["docker-example-01/shop"] },
      { IP_DEPLOY: "fake", IP_DESIRED_STATE: "fake" },
    );
    const w = buildDriftChecks(config, { store: createMemoryStore(), clock, gate: gateStub });
    expect(await w?.reconciler.view("docker-example-01/shop")).toMatchObject({
      effective: true,
      source: "config",
    });
    expect(await w?.reconciler.view("docker-example-01/blog")).toMatchObject({
      effective: false,
      source: "off",
    });
  });
});

const gateStub = {
  planChange: async () => {
    throw new Error("no plan expected");
  },
  listPlans: async () => ({ items: [], nextCursor: null }),
} as never;
