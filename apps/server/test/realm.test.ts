import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isRealmSecretVariable, REALM_SECTIONS } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { CONFIG_VARIABLES, ConfigError, type Env, loadConfig } from "../src/config.js";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");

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

const files = (map: Record<string, string>) => (path: string) => {
  const text = map[path];
  if (text === undefined) throw new Error("ENOENT");
  return text;
};

const problemsOf = (env: Env, read: (p: string) => string): readonly string[] => {
  try {
    loadConfig(env, read);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems;
    throw err;
  }
  throw new Error("expected ConfigError");
};

const REALM = "/config/realm.yaml";

describe("realm layer", () => {
  it("fills unset variables from settings, and the environment wins", () => {
    const read = files({
      [REALM]:
        "version: 1\nsettings:\n  IP_PORT: 9090\n  IP_TIMEZONE: Europe/Berlin\n  IP_PLAN_TTL_MINUTES: 30\n",
    });
    const c = loadConfig({ ...base, IP_REALM_FILE: REALM, IP_PLAN_TTL_MINUTES: "45" }, read);
    expect(c.port).toBe(9090);
    expect(c.timeZone).toBe("Europe/Berlin");
    expect(c.planTtlMinutes).toBe(45);
    const src = (n: string) => c.realm.variables.find((v) => v.name === n)?.source;
    expect(src("IP_PORT")).toBe("realm");
    expect(src("IP_PLAN_TTL_MINUTES")).toBe("env");
    expect(src("IP_AUDIT_READ_WINDOW_SEC")).toBe("default");
  });

  it("joins a list setting with commas and writes booleans as text", () => {
    const read = files({
      [REALM]:
        "version: 1\nsettings:\n  IP_OIDC_OPERATOR_SUBJECTS: [alice, bob]\n  IP_OIDC_ALLOW_INSECURE_HTTP: true\n",
    });
    const c = loadConfig(
      { ...base, IP_OIDC_OPERATOR_GROUP: undefined, IP_REALM_FILE: REALM },
      read,
    );
    expect(c.oidc.operatorSubjects).toEqual(["alice", "bob"]);
    expect(c.oidc.allowInsecureHttp).toBe(true);
  });

  it("serves a section to the existing loader as a virtual file", () => {
    const read = files({
      [REALM]:
        "version: 1\nbackupSubjects:\n  defaults: { intervalHours: 12, graceRatio: 0.25 }\n  services:\n    - name: db\n",
    });
    const c = loadConfig({ ...base, IP_REALM_FILE: REALM }, read);
    expect(c.backup.subjectsConfig.defaults).toEqual({ intervalHours: 12, graceRatio: 0.25 });
    expect(c.backup.subjectsConfig.services).toEqual([{ name: "db" }]);
    const s = c.realm.sections.find((x) => x.section === "backupSubjects");
    expect(s?.source).toBe("realm");
  });

  it("lets the environment replace a section as a whole", () => {
    const read = files({
      [REALM]: "version: 1\nbackupSubjects:\n  services:\n    - name: from-realm\n",
      "/etc/subjects.json": JSON.stringify({ services: [{ name: "from-env" }] }),
    });
    const c = loadConfig(
      { ...base, IP_REALM_FILE: REALM, IP_BACKUP_SUBJECTS_FILE: "/etc/subjects.json" },
      read,
    );
    expect(c.backup.subjectsConfig.services).toEqual([{ name: "from-env" }]);
    expect(c.realm.sections.find((x) => x.section === "backupSubjects")?.source).toBe("env");
  });

  it("passes text sections through unchanged", () => {
    const read = files({
      [REALM]: "version: 1\nsettings:\n  IP_AUTHZ: cedar\nauthzPolicy: |\n  // no policy\n",
    });
    const c = loadConfig({ ...base, IP_REALM_FILE: REALM }, read);
    expect(c.authz.policies).toHaveLength(1);
    expect(c.authz.policies[0]?.text).toContain("// no policy");
  });

  it("refuses a secret setting by name, never echoing a value", () => {
    const read = files({
      [REALM]:
        "version: 1\nsettings:\n  IP_SESSION_SECRET: hunter2-hunter2-hunter2-hunter2-hunter2\n  IP_LLM_API_KEY_FILE: /x\n",
    });
    const problems = problemsOf({ ...base, IP_REALM_FILE: REALM }, read);
    expect(problems.some((p) => p.includes("settings.IP_SESSION_SECRET: refused"))).toBe(true);
    expect(problems.some((p) => p.includes("settings.IP_LLM_API_KEY_FILE: refused"))).toBe(true);
    expect(problems.join("\n")).not.toContain("hunter2");
  });

  it("refuses a secret-shaped top-level key by name", () => {
    const read = files({ [REALM]: "version: 1\nsessionSecret: abc\n" });
    const problems = problemsOf({ ...base, IP_REALM_FILE: REALM }, read);
    expect(problems.some((p) => p.includes("sessionSecret: refused"))).toBe(true);
  });

  it("refuses an unknown key, a wrong version and an unknown setting", () => {
    const read = files({
      [REALM]: "version: 2\nfrobnicate: 1\nsettings:\n  IP_NOT_A_THING: 1\n",
    });
    const problems = problemsOf({ ...base, IP_REALM_FILE: REALM }, read);
    expect(problems).toContain(`IP_REALM_FILE: ${REALM}: frobnicate: unknown key`);
    expect(problems).toContain(`IP_REALM_FILE: ${REALM}: version: must be 1`);
    expect(problems.some((p) => p.includes("settings.IP_NOT_A_THING"))).toBe(true);
  });

  it("names the manifest path and section in a section problem", () => {
    const read = files({
      [REALM]: "version: 1\nbackupSubjects:\n  defaults: { intervalHours: 0 }\n",
    });
    const problems = problemsOf({ ...base, IP_REALM_FILE: REALM }, read);
    const hit = problems.find((p) => p.startsWith(`IP_REALM_FILE: ${REALM}: backupSubjects.`));
    expect(hit).toBeDefined();
    expect(problems.join("\n")).not.toContain("realm:backupSubjects");
  });

  it("reports an unreadable and an unparseable manifest", () => {
    expect(problemsOf({ ...base, IP_REALM_FILE: "/missing" }, files({}))).toEqual([
      "IP_REALM_FILE: /missing: the file cannot be read",
    ]);
    const bad = problemsOf({ ...base, IP_REALM_FILE: REALM }, files({ [REALM]: "a: [1, 2" }));
    expect(bad).toEqual([`IP_REALM_FILE: ${REALM}: the file is not valid YAML`]);
  });

  it("reports manifest and loader problems together", () => {
    const read = files({ [REALM]: "version: 1\nfrobnicate: 1\n" });
    const problems = problemsOf({ ...base, IP_REALM_FILE: REALM, IP_PORT: "nope" }, read);
    expect(problems.some((p) => p.includes("frobnicate"))).toBe(true);
    expect(problems.some((p) => p.startsWith("IP_PORT:"))).toBe(true);
  });

  it("shows secrets as set or missing and never a value", () => {
    const read = files({ [REALM]: "version: 1\n" });
    const c = loadConfig({ ...base, IP_REALM_FILE: REALM }, read);
    const text = JSON.stringify(c.realm);
    expect(text).not.toContain("client-secret-value");
    expect(text).not.toContain("ip-db-pass");
    expect(c.realm.variables.find((v) => v.name === "IP_SESSION_SECRET")?.state).toBe("set");
    expect(c.realm.variables.find((v) => v.name === "IP_LLM_API_KEY")?.state).toBe("missing");
  });

  it("without a manifest behaves as before", () => {
    const c = loadConfig(base);
    expect(c.realm.manifest).toBeNull();
    expect(c.realm.sections.every((s) => s.source === "default")).toBe(true);
  });
});

describe("realm sections table", () => {
  it("names each variable as a known, non-secret variable", () => {
    for (const s of REALM_SECTIONS) {
      expect(CONFIG_VARIABLES).toContain(s.variable);
      expect(isRealmSecretVariable(s.variable)).toBe(false);
    }
  });
});

describe("demo equivalence (D7)", () => {
  const demo = parseYaml(readFileSync(resolve(repo, "deploy/compose.demo.yaml"), "utf8")) as {
    services: { app: { environment: Record<string, string> } };
  };
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(demo.services.app.environment)) {
    if (!String(v).includes("${")) env[k] = String(v);
  }
  const demoFile = (p: string) =>
    readFileSync(resolve(repo, "deploy/demo", p.split("/").pop() ?? ""), "utf8");

  // The effective configuration, minus the places that name where it was read from.
  const strip = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(strip);
    if (v !== null && typeof v === "object") {
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>)
          .filter(
            ([k]) => k !== "realm" && !/^(file|subjectsFile|skipFile|declarationsFile)$/.test(k),
          )
          .map(([k, x]) => [k, strip(x)]),
      );
    }
    return v;
  };

  it("loads the same effective configuration from variables and files, and from a manifest", () => {
    const viaFiles = loadConfig(env, demoFile);

    const sectionVars = new Map(REALM_SECTIONS.map((s) => [s.variable, s.section]));
    const manifest: Record<string, unknown> = { version: 1, settings: {} };
    const keep: Record<string, string> = {};
    for (const [k, v] of Object.entries(env)) {
      const section = sectionVars.get(k);
      if (section !== undefined) manifest[section] = JSON.parse(demoFile(v));
      else if (isRealmSecretVariable(k) || !CONFIG_VARIABLES.includes(k)) keep[k] = v;
      else (manifest.settings as Record<string, string>)[k] = v;
    }
    const read = (p: string) => (p === REALM ? JSON.stringify(manifest) : demoFile(p));
    const viaManifest = loadConfig({ ...keep, IP_REALM_FILE: REALM }, read);

    expect(Object.keys(manifest).length).toBeGreaterThan(3);
    expect(strip(viaManifest)).toEqual(strip(viaFiles));
    expect(viaManifest.realm.manifest).toBe(REALM);
  });
});
