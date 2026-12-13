// Spec 121 T001: IP_WIKIS_FILE is parsed and schema-checked at start-up, and a bad file fails with
// an error that names the docs page. The file is read through the injected reader.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";
import { folderWikiBuilder } from "../src/wikis-wiring.js";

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
const FILE = "/etc/infra-plane/wikis.yaml";

const entry = {
  name: "lab-wiki",
  label: "Lab wiki",
  adapter: "folder",
  path: "/wikis/lab",
  version: { basis: "fixed", value: "2026.1" },
};
const loadText = (text: string) =>
  loadConfig({ ...base, IP_WIKIS_FILE: FILE }, (p) => (p === FILE ? text : ""));
const load = (value: unknown) => loadText(JSON.stringify(value));
const problemsOf = (text: string): string => {
  try {
    loadText(text);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

describe("IP_WIKIS_FILE", () => {
  it("is empty when unset", () => {
    expect(loadConfig(base).wikis).toEqual([]);
  });

  it("reads a YAML file with a wikis list, and defaults enabled to true", () => {
    const c = loadText(
      [
        "wikis:",
        "  - name: lab-wiki",
        "    label: Lab wiki",
        "    adapter: folder",
        "    path: /wikis/lab",
        "    version:",
        "      basis: mtime",
        "  - name: repo-wiki",
        "    label: Repo wiki",
        "    adapter: folder",
        "    path: /wikis/repo",
        "    enabled: false",
        "    version: { basis: fixed, value: v3 }",
      ].join("\n"),
    );
    expect(c.wikis).toEqual([
      {
        name: "lab-wiki",
        label: "Lab wiki",
        adapter: "folder",
        path: "/wikis/lab",
        version: { basis: "mtime" },
        enabled: true,
      },
      {
        name: "repo-wiki",
        label: "Repo wiki",
        adapter: "folder",
        path: "/wikis/repo",
        version: { basis: "fixed", value: "v3" },
        enabled: false,
      },
    ]);
  });

  it("reads JSON, as an object or as the list itself", () => {
    expect(load({ wikis: [entry] }).wikis.map((w) => w.name)).toEqual(["lab-wiki"]);
    expect(load([entry]).wikis.map((w) => w.name)).toEqual(["lab-wiki"]);
  });

  it("names the file, the wiki, the key and the docs page for a bad entry", () => {
    const p = problemsOf(JSON.stringify([{ ...entry, adapter: "ftp", path: "relative" }]));
    expect(p).toContain(`IP_WIKIS_FILE: ${FILE}: [0] "lab-wiki": adapter:`);
    expect(p).toContain('[0] "lab-wiki": path:');
    expect(p).toContain("docs/wikis.md");
  });

  it("refuses the bundled name, a name that is not kebab-case, an unknown key and a bad version", () => {
    expect(problemsOf(JSON.stringify([{ ...entry, name: "app-docs" }]))).toContain("bundled wiki");
    expect(problemsOf(JSON.stringify([{ ...entry, name: "Lab_Wiki" }]))).toContain("kebab-case");
    expect(problemsOf(JSON.stringify([{ ...entry, surprise: 1 }]))).toContain("surprise");
    expect(problemsOf(JSON.stringify([{ ...entry, version: { basis: "git" } }]))).toContain(
      "version",
    );
  });

  it("refuses a duplicate name, an empty list, text that is not a list and an unreadable file", () => {
    expect(problemsOf(JSON.stringify([entry, entry]))).toContain("must be unique");
    expect(problemsOf("[]")).toContain("non-empty `wikis` list");
    expect(problemsOf("just: text")).toContain("wikis");
    expect(problemsOf("a: [unclosed")).toContain("not valid YAML or JSON");
    expect(() =>
      loadConfig({ ...base, IP_WIKIS_FILE: FILE }, () => {
        throw new Error("ENOENT");
      }),
    ).toThrow(/cannot be read[\s\S]*docs\/wikis\.md|docs\/wikis\.md[\s\S]*cannot be read/);
  });
});

describe("the demo's wikis file", () => {
  const demoDir = join(dirname(fileURLToPath(import.meta.url)), "../../../deploy/demo");

  it("loads, and its fixture wiki is valid and holds no site data", () => {
    const c = loadConfig({ ...base, IP_WIKIS_FILE: join(demoDir, "wikis.yaml") }, (p) =>
      readFileSync(p, "utf8"),
    );
    expect(c.wikis).toMatchObject([
      {
        name: "lab-wiki",
        path: "/srv/demo/wikis/lab",
        version: { basis: "fixed", value: "demo-1" },
      },
    ]);
    const built = folderWikiBuilder({
      ...(c.wikis[0] as NonNullable<(typeof c.wikis)[0]>),
      path: join(demoDir, "wikis/lab"),
    });
    expect(built.problems).toEqual([]);
    expect(built.port.describe()).toMatchObject({ name: "lab-wiki", version: "demo-1" });
    expect(built.port.search("boot order after a power cut", 3)[0]?.name).toBe("boot-order");
  });
});
