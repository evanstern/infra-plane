// Spec 056 T008: desired-state configuration (IP_DESIRED_STATE_FILE, IP_DESIRED_STATE) and its
// wiring into the drift service. Files are read through the injected reader or from a temporary
// directory; no repository or host is ever contacted.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRuntimeInventoryService } from "@infra-plane/core";
import { createDemoRuntimes } from "@infra-plane/runtime-fake";
import { describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";
import { buildDrift } from "../src/drift-wiring.js";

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
const FILE = "/etc/infra-plane/desired-state.json";
const clock = () => new Date();

const withFile = (body: unknown, env: Env = {}) =>
  loadConfig({ ...base, IP_DESIRED_STATE_FILE: FILE, ...env }, () => JSON.stringify(body));
const problemsOf = (body: unknown, env: Env = {}): string => {
  try {
    withFile(body, env);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

const repo = {
  id: "repo",
  adapter: "iac-dir",
  root: "/srv/infra-checkout",
  patterns: ["services/{host}/{stack}/compose.yaml"],
};

describe("desired-state configuration", () => {
  it("is absent when nothing is set", () => {
    expect(loadConfig(base).desiredState).toBeNull();
  });

  it("parses an iac-dir source; the role defaults to declared", () => {
    const c = withFile(
      {
        sources: [
          { ...repo, hosts: { "repo-a": "docker-example-01" } },
          { id: "placement", adapter: "catalog" },
        ],
      },
      { IP_CATALOG: "fake" },
    );
    expect(c.desiredState).toEqual({
      source: "file",
      file: FILE,
      sources: [
        { ...repo, role: "declared", hosts: { "repo-a": "docker-example-01" } },
        { id: "placement", adapter: "catalog", role: "declared" },
      ],
    });
  });

  it("accepts the on-host role and a fixed host", () => {
    const c = withFile({
      sources: [
        { ...repo, role: "on-host", patterns: ["{stack}/compose.yaml"], host: "docker-example-01" },
      ],
    });
    expect(c.desiredState?.source === "file" && c.desiredState.sources[0]).toMatchObject({
      role: "on-host",
      host: "docker-example-01",
    });
  });

  it("every problem names the file, the source and key, and docs/desired-state.md", () => {
    const p = problemsOf({ sources: [{ ...repo, root: undefined, patterns: [] }] });
    const lines = p.split("\n");
    expect(lines.length).toBeGreaterThanOrEqual(2);
    for (const l of lines) {
      expect(l).toContain("IP_DESIRED_STATE_FILE");
      expect(l).toContain(FILE);
      expect(l).toContain("docs/desired-state.md");
    }
    expect(p).toMatch(/sources\[0\] "repo": root is required/);
    expect(p).toMatch(/sources\[0\] "repo": patterns must list at least one pattern/);
  });

  it("refuses a pattern that is not usable, naming the pattern", () => {
    expect(
      problemsOf({ sources: [{ ...repo, patterns: ["services/{host}/compose.yaml"] }] }),
    ).toContain('pattern "services/{host}/compose.yaml": must contain {stack} exactly once');
    expect(problemsOf({ sources: [{ ...repo, patterns: ["{stack}/c.yaml"] }] })).toContain(
      "has no {host}; add it, or set the source's host",
    );
    expect(problemsOf({ sources: [{ ...repo, patterns: ["../{host}/{stack}.yaml"] }] })).toContain(
      'must not contain "." or ".."',
    );
  });

  it("refuses duplicate ids, a bad id, an unknown adapter, an unknown role and an unknown key", () => {
    expect(problemsOf({ sources: [repo, { ...repo }] })).toContain(
      'sources[1] "repo": duplicate source id',
    );
    expect(problemsOf({ sources: [{ ...repo, id: "bad id" }] })).toMatch(/id: must start/);
    expect(problemsOf({ sources: [{ ...repo, adapter: "git-fetch" }] })).toMatch(
      /adapter: must be "iac-dir", "catalog" or "fake"/,
    );
    expect(problemsOf({ sources: [{ ...repo, role: "wanted" }] })).toMatch(
      /role: must be "declared" or "on-host"/,
    );
    expect(problemsOf({ sources: [{ ...repo, rooot: "x" }] })).toMatch(/rooot/);
  });

  it("refuses keys an adapter does not use", () => {
    const p = problemsOf(
      { sources: [{ id: "c", adapter: "catalog", root: "/x", patterns: ["a"], hosts: {} }] },
      {
        IP_CATALOG: "fake",
      },
    );
    expect(p).toContain('sources[0] "c": root is not used by adapter catalog');
    expect(p).toContain("patterns is not used by adapter catalog");
    expect(p).toContain("hosts is not used by adapter catalog");
  });

  it("refuses the catalog adapter when no service catalog is configured", () => {
    expect(problemsOf({ sources: [{ id: "c", adapter: "catalog" }] })).toContain(
      "adapter catalog needs the service catalog; set IP_CATALOG or IP_CATALOG_FILE",
    );
  });

  it("refuses adapter fake in production", () => {
    expect(
      problemsOf({ sources: [{ id: "f", adapter: "fake" }] }, { NODE_ENV: "production" }),
    ).toContain("adapter fake is not allowed when NODE_ENV=production");
    expect(withFile({ sources: [{ id: "f", adapter: "fake" }] }).desiredState).toMatchObject({
      source: "file",
    });
  });

  it("refuses a file that is empty, not JSON, unreadable or not an object", () => {
    expect(problemsOf({ sources: [] })).toContain("sources: must list at least one source");
    expect(problemsOf([])).toMatch(/expected object/);
    expect(() => loadConfig({ ...base, IP_DESIRED_STATE_FILE: FILE }, () => "{nope")).toThrow(
      /not valid JSON/,
    );
    expect(() =>
      loadConfig({ ...base, IP_DESIRED_STATE_FILE: FILE }, () => {
        throw new Error("EACCES");
      }),
    ).toThrow(/cannot be read/);
    expect(() => loadConfig({ ...base, IP_DESIRED_STATE_FILE: FILE }, () => "{nope")).toThrow(
      /docs\/desired-state\.md/,
    );
  });

  it("IP_DESIRED_STATE=fake selects the demo source; with the file or in production it is refused", () => {
    expect(loadConfig({ ...base, IP_DESIRED_STATE: "fake" }).desiredState).toEqual({
      source: "fake",
    });
    expect(() =>
      loadConfig({ ...base, IP_DESIRED_STATE: "fake", IP_DESIRED_STATE_FILE: FILE }, () => "{}"),
    ).toThrow(/choose one/);
    expect(() => loadConfig({ ...base, IP_DESIRED_STATE: "fake", NODE_ENV: "production" })).toThrow(
      /not allowed/,
    );
    expect(() => loadConfig({ ...base, IP_DESIRED_STATE: "git" })).toThrow(/must be "fake"/);
  });
});

describe("drift wiring", () => {
  const fakeConfig = () => loadConfig({ ...base, IP_DESIRED_STATE: "fake" });

  it("builds nothing when nothing is configured", () => {
    expect(buildDrift(loadConfig(base), { clock, catalog: () => undefined })).toBeNull();
  });

  it("builds the demo source: three drifted stacks over the demo runtime, nothing else", async () => {
    const demo = createDemoRuntimes();
    const runtime = createRuntimeInventoryService(
      demo.map((d) => ({ port: d.runtime, vmid: d.vmid })),
      { clock },
    );
    await runtime.refreshNow();
    const drift = buildDrift(fakeConfig(), { clock, runtime, catalog: () => undefined });
    expect(drift?.sources().map((s) => [s.id, s.adapter, s.role])).toEqual([
      ["demo-repo", "fake", "declared"],
    ]);
    const report = await drift?.report();
    const drifted = report?.stacks.map((s) => [s.stack, s.findings.map((f) => f.kind)]);
    expect(drifted).toEqual([
      ["proxy", ["image-differs"]],
      ["shop", ["unit-extra"]],
      ["metrics", ["undeclared"]],
    ]);
  });

  it("builds an iac-dir source over a directory, through the host map", async () => {
    const root = mkdtempSync(join(tmpdir(), "drift-wiring-"));
    mkdirSync(join(root, "services/repo-a/web"), { recursive: true });
    writeFileSync(
      join(root, "services/repo-a/web/compose.yaml"),
      "services:\n  app:\n    image: example.internal/app:1\n",
    );
    const config = loadConfig({ ...base, IP_DESIRED_STATE_FILE: FILE }, () =>
      JSON.stringify({
        sources: [
          {
            id: "repo",
            adapter: "iac-dir",
            root,
            patterns: ["services/{host}/{stack}/compose.yaml"],
            hosts: { "repo-a": "docker-example-01" },
          },
        ],
      }),
    );
    const report = await buildDrift(config, { clock, catalog: () => undefined })?.report();
    expect(report?.stacks.map((s) => `${s.host}/${s.stack}`)).toEqual(["docker-example-01/web"]);
    expect(report?.sources[0]).toMatchObject({ id: "repo", adapter: "iac-dir", ok: true });
  });

  it("reports a missing root as an unreadable source and still answers", async () => {
    const config = loadConfig({ ...base, IP_DESIRED_STATE_FILE: FILE }, () =>
      JSON.stringify({ sources: [{ ...repo, root: join(tmpdir(), "no-such-checkout-dir") }] }),
    );
    const report = await buildDrift(config, { clock, catalog: () => undefined })?.report();
    expect(report?.stacks).toEqual([]);
    expect(report?.sources[0]).toMatchObject({ ok: false });
    expect(report?.sources[0]?.error).toContain("root directory");
  });
});
